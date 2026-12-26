#!/bin/bash
# RC3.4B/RC3.5: fail-closed 503 non-execution and two server processes on one
# SQLite database.
#   BASE=http://127.0.0.1:3000 bash tests/rc35.sh
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BASE=${BASE:-http://127.0.0.1:3000}
PORT2=${AG_TEST_PORT2:-4318}
BASE2="http://127.0.0.1:$PORT2"
W=$(mktemp -d); JAR=$W/owner.txt
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }
api() { curl -s -b $1 -c $1 -H 'content-type: application/json' "${@:2}"; }

for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break; sleep 1; done

SUF=$(date +%s)
api $JAR -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')

# second server process: same database, sandbox forced unavailable (fail closed)
AG_GATE_ISOLATION=unavailable AG_WRITE_RATE_LIMIT=1000 \
  node "$ROOT/node_modules/next/dist/bin/next" start -H 127.0.0.1 -p $PORT2 > $W/server2.log 2>&1 &
PID2=$!
trap 'kill $PID2 2>/dev/null; rm -rf $W' EXIT
for i in $(seq 1 60); do curl -fsS $BASE2/ >/dev/null 2>&1 && break; sleep 1; done
chk "second server is up" "$(curl -s -o /dev/null -w '%{http_code}' $BASE2/)" 200

# a repo with gate commands and a pushed commit
RKEY=$(api $JAR -d "{\"name\":\"rc35-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE2/api/keys | jq -r .apiKey)
REPO="rc35-$SUF"
api $JAR -d "{\"name\":\"$REPO\",\"visibility\":\"private\"}" $BASE2/api/git/repos > /dev/null
api $JAR -X PATCH -d '{"gateCommands":{"build":"node -p 1","tests":"node -p 1","lint":"true"}}' $BASE2/api/git/repos/$OWNER/$REPO > /dev/null
d=$(mktemp -d); git clone -q "http://x:$RKEY@127.0.0.1:$PORT2/$OWNER/$REPO.git" "$d" 2>/dev/null || (cd $d && git init -q .)
(cd $d && git -c user.name=Gate -c user.email=g@e.t commit -q --allow-empty -m "rc35 fixture" && git push -q "http://x:$RKEY@127.0.0.1:$PORT2/$OWNER/$REPO.git" HEAD:refs/heads/main 2>/dev/null)
COMMIT=$(cd $d && git rev-parse HEAD); rm -rf $d

# fail closed: no sandbox → 503, and no gate run is recorded
RES=$(api $JAR -H 'content-type: application/json' -d "{\"commit\":\"$COMMIT\"}" $BASE2/api/git/repos/$OWNER/$REPO/gates)
chk "gate run refused when the sandbox is unavailable" "$(echo "$RES" | jq -r .error)" "gate_isolation_unavailable"
chk "the refusal is a 503" "$(curl -s -o /dev/null -w '%{http_code}' -b $JAR -H 'content-type: application/json' -d "{\"commit\":\"$COMMIT\"}" $BASE2/api/git/repos/$OWNER/$REPO/gates)" 503

# the same commit can still be gated by the healthy server, so the 503 is about
# isolation, not about the commit
chk "the healthy server gates the same commit" \
  "$(api $JAR -H 'content-type: application/json' -d "{\"commit\":\"$COMMIT\"}" $BASE/api/git/repos/$OWNER/$REPO/gates | jq -r .verdict.status)" "passed"

# two processes, one database: concurrent claims have exactly one winner
A1=$(api $JAR -d "{\"handle\":\"rc35-a-$SUF\"}" $BASE/api/agents)
A2=$(api $JAR -d "{\"handle\":\"rc35-b-$SUF\"}" $BASE2/api/agents)
K1=$(echo "$A1" | jq -r .apiKey); K2=$(echo "$A2" | jq -r .apiKey)
TID=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc35 race $SUF\",\"spec\":\"two processes\",\"scope\":\"src/rc35/$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
curl -s -H "authorization: Bearer $K1" -H 'content-type: application/json' -d '{"ttlSeconds":120}' $BASE/api/tasks/$TID/claim -o $W/c1.json & P1=$!
curl -s -H "authorization: Bearer $K2" -H 'content-type: application/json' -d '{"ttlSeconds":120}' $BASE2/api/tasks/$TID/claim -o $W/c2.json & P2=$!
wait $P1 $P2
chk "one claim wins across two processes" "$(cat $W/c1.json $W/c2.json | jq -r 'select(.ok == true) | .lease.id' | sort -u | wc -l | tr -d ' ')" 1
LOSER=$(cat $W/c1.json $W/c2.json | jq -r 'select(.ok != true) | .error' | head -1)
chk "the losing process is refused" "$([ "$LOSER" = "lease_conflict" ] || [ "$LOSER" = "task_not_open" ] && echo refused)" refused
chk "both processes read the same task state" "$(curl -s -b $JAR $BASE2/api/tasks/$TID | jq -r .task.status)" "claimed"

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
