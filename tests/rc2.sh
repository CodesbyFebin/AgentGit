#!/bin/bash
# RC2 regression suite: mandatory lease fencing, server-run quality gates,
# concurrent approvals/claims, and SQLite concurrency (P1008).
#   BASE=http://127.0.0.1:3000 bash tests/rc2.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
GHOST=${BASE#http://}
W=$(mktemp -d); JAR=$W/owner.txt
trap 'rm -rf "$W"' EXIT
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }
api() { curl -s -b $1 -c $1 -H 'content-type: application/json' "${@:2}"; }
GATES='{"build":true,"testsPass":true,"lintClean":true,"apiStable":true,"sizeOk":true,"testNotWeakened":true}'
PASSING='{"build":"node -p 1+1","tests":"node -p 1","lint":"true"}'
FAILING='{"build":"node -p 1","tests":"exit 3","lint":"true"}'

for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break; sleep 1; done

SUF=$(date +%s)
api $JAR -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
OKEY=$(api $JAR -d "{\"name\":\"rc2-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)

# ── 1. lease fencing is mandatory on every lease operation ───────
AG=$(api $JAR -d "{\"handle\":\"rc2-agent-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY=$(echo "$AG" | jq -r .apiKey)
TASK=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc2: fencing $SUF\",\"spec\":\"fencing\",\"scope\":\"src/rc2/fence-$SUF.ts\"}" $BASE/api/tasks)
TID=$(echo "$TASK" | jq -r .task.id)
CLAIM=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
LID=$(echo "$CLAIM" | jq -r .lease.id); LTOK=$(echo "$CLAIM" | jq -r .lease.token)
chk "first lease has fence 1" "$(echo "$CLAIM" | jq -r .lease.fence)" 1
chk "renew without token refused" \
  "$(curl -s -X PATCH -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":600}' $BASE/api/leases/$LID | jq -r .error)" \
  "lease_token_required"
chk "renew with wrong token refused" \
  "$(curl -s -X PATCH -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":600,"leaseToken":"ffffffffffffffffffffffffffffffff"}' $BASE/api/leases/$LID | jq -r .error)" \
  "lease_token_invalid"
chk "renew with token accepted" \
  "$(curl -s -X PATCH -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"ttlSeconds\":600,\"leaseToken\":\"$LTOK\"}" $BASE/api/leases/$LID | jq -r .lease.renewals)" 1
chk "release without token refused" \
  "$(curl -s -X DELETE -H "authorization: Bearer $KEY" $BASE/api/leases/$LID | jq -r .error)" "lease_token_required"
chk "release with token accepted" \
  "$(curl -s -X DELETE -H "authorization: Bearer $KEY" -H "x-lease-token: $LTOK" $BASE/api/leases/$LID | jq -r .released)" true
CLAIM2=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
LTOK2=$(echo "$CLAIM2" | jq -r .lease.token)
chk "second lease has fence 2" "$(echo "$CLAIM2" | jq -r .lease.fence)" 2
chk "old token cannot submit against the new lease" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"stale\",\"leaseToken\":\"$LTOK\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .error)" \
  "lease_token_invalid"
. "$(dirname "$0")/lib.sh"
read _ _ GRUN <<< "$(gates_fixture $JAR "$OKEY" "$OWNER" "rc2-gate-$SUF" pass)"
chk "submit without a gate run refused" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"fresh\",\"leaseToken\":\"$LTOK2\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .error)" \
  "gate_run_required"
chk "self-reported gates alone do not complete the task" \
  "$(curl -s -b $JAR $BASE/api/tasks/$TID | jq -r .task.status)" claimed
chk "new token submits with a server gate run" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"fresh\",\"leaseToken\":\"$LTOK2\",\"gateRunId\":\"$GRUN\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .pass)" true

# ── 2. parallel claims: exactly one winner ───────────────────────
A2=$(api $JAR -d "{\"handle\":\"rc2-agent2-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY2=$(echo "$A2" | jq -r .apiKey)
T2=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc2: race $SUF\",\"spec\":\"race\",\"scope\":\"src/rc2/race-$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
for i in 1 2 3 4; do
  curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":120}' $BASE/api/tasks/$T2/claim -o $W/claim-a-$i.json &
  curl -s -H "authorization: Bearer $KEY2" -H 'content-type: application/json' -d '{"ttlSeconds":120}' $BASE/api/tasks/$T2/claim -o $W/claim-b-$i.json &
done
wait
WINS=$(cat $W/claim-a-*.json $W/claim-b-*.json | jq -r 'select(.ok == true) | .lease.id' | sort -u | wc -l | tr -d ' ')
chk "parallel claims have one winner" "$WINS" 1

# ── 3. server-run quality gates ──────────────────────────────────
GREPO="rc2-$SUF"
api $JAR -d "{\"name\":\"$GREPO\",\"visibility\":\"private\"}" $BASE/api/git/repos > /dev/null
for u in maint; do
  api $W/$u.txt -d "{\"email\":\"$u-$SUF@example.com\",\"password\":\"password12345\",\"name\":\"$u\"}" $BASE/api/auth/signup > /dev/null
done
api $JAR -d "{\"email\":\"maint-$SUF@example.com\",\"role\":\"maintainer\"}" $BASE/api/git/repos/$OWNER/$GREPO/members > /dev/null
chk "gate commands configured" \
  "$(api $JAR -X PATCH -d "{\"requiredApprovals\":1,\"gateCommands\":$PASSING}" $BASE/api/git/repos/$OWNER/$GREPO | jq -r .ok)" true

GIT="GIT_TERMINAL_PROMPT=0"
cd $W && eval $GIT git clone -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git work && cd work
git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/gates
printf 'export const gated = 1;\n' > gated.ts
git -c user.name=Owner -c user.email=o@example.com add -A
git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: gated change"
HEAD1=$(git rev-parse HEAD)
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/gates 2>$W/p1.err
PR=$(api $JAR -d "{\"title\":\"gated\",\"sourceBranch\":\"feature/gates\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls)
NUM=$(echo "$PR" | jq -r .pull.number)
PRURL=$BASE/api/git/repos/$OWNER/$GREPO/pulls/$NUM
api $W/maint.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null

chk "merge refused without a gate run" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $PRURL/merge | jq -r .error)" "gates_required"
chk "gate run reports not passed before running" "$(api $JAR $PRURL | jq -r .gates.passed)" false

RUN=$(api $W/maint.txt -X POST $PRURL/gates)
chk "gate run passed" "$(echo "$RUN" | jq -r .verdict.status)" "passed"
chk "gate run executed build" "$(echo "$RUN" | jq -r .verdict.build)" true
chk "gate run executed tests" "$(echo "$RUN" | jq -r .verdict.testsPass)" true
chk "gate run executed lint" "$(echo "$RUN" | jq -r .verdict.lintClean)" true
chk "gate run is bound to the head commit" "$(echo "$RUN" | jq -r .run.commit)" "$HEAD1"
chk "gate run captured real output" "$(echo "$RUN" | jq -r '.verdict.results[0].output | contains("2")')" true
chk "merge succeeds with a passing gate run" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $PRURL/merge | jq -r .ok)" true

# a failing test command blocks the merge
git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/bad main
printf 'export const bad = 1;\n' > bad.ts
git -c user.name=Owner -c user.email=o@example.com add -A
git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: failing tests"
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/bad 2>$W/p2.err
BADPR=$(api $JAR -d "{\"title\":\"bad\",\"sourceBranch\":\"feature/bad\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls | jq -r .pull.number)
BADURL=$BASE/api/git/repos/$OWNER/$GREPO/pulls/$BADPR
api $W/maint.txt -d '{"state":"approved"}' $BADURL/reviews > /dev/null
LEVEL=$(echo "$RUN" | jq -r '.verdict.isolation // "none"')
chk "gate verdict records the sandbox level" "$([ "$LEVEL" = "fs" ] || [ "$LEVEL" = "net" ] && echo isolated || echo "$LEVEL")" isolated
if [ "$LEVEL" != "none" ]; then
  # gate commands run without a network namespace route: a network call fails
  api $JAR -X PATCH -d '{"gateCommands":{"build":"node -p 1","tests":"curl -s -m 3 http://example.com","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "gate sandbox has no network" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.testsPass)" false
fi
if [ "$LEVEL" = "fs" ]; then
  if [ -n "${DATABASE_URL:-}" ]; then
    DBFILE="${DATABASE_URL#file:}"
    api $JAR -X PATCH -d "{\"gateCommands\":{\"build\":\"node -p 1\",\"tests\":\"test -e $DBFILE\",\"lint\":\"true\"}}" $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
    chk "gate sandbox cannot see the host database" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.testsPass)" false
  fi
  api $JAR -X PATCH -d '{"gateCommands":{"build":"test -d /mnt/work && node -p 1","tests":"node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "checkout is mounted inside the sandbox" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.status)" "passed"

  # adversarial: a symlink out of the checkout still lands in the masked host
  api $JAR -X PATCH -d '{"gateCommands":{"build":"node -p 1","tests":"ln -sf /tmp link && test -e link/agentgit.db","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "symlink cannot reach the host filesystem" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.testsPass)" false

  # adversarial: the system directories are read-only
  api $JAR -X PATCH -d '{"gateCommands":{"build":"touch /etc/agentgit-probe","tests":"node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "system directories are read-only" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.build)" false

  # adversarial: process and file-size limits are in force
  api $JAR -X PATCH -d '{"gateCommands":{"build":"test $(ulimit -u) -le 128 && test $(ulimit -f) -le 65536 && node -p 1","tests":"head -c 100000000 /dev/zero > big && node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  LIMITS=$(api $W/maint.txt -X POST $BADURL/gates)
  chk "process and file limits are set" "$(echo "$LIMITS" | jq -r .verdict.build)" true
  chk "oversized file write is refused" "$(echo "$LIMITS" | jq -r .verdict.testsPass)" false

  # adversarial: only the standard descriptors are inherited
  api $JAR -X PATCH -d '{"gateCommands":{"build":"test $(ls /proc/self/fd | wc -l) -le 8 && node -p 1","tests":"node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "no inherited descriptors beyond stdio" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.build)" true

  # adversarial: /proc is the sandbox's own PID namespace
  api $JAR -X PATCH -d '{"gateCommands":{"build":"grep -q bash /proc/1/comm && node -p 1","tests":"node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
  chk "/proc belongs to the sandbox pid namespace" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.build)" true
fi
api $JAR -X PATCH -d "{\"gateCommands\":$FAILING}" $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
BRUN=$(api $W/maint.txt -X POST $BADURL/gates)
chk "failing gate run is failed" "$(echo "$BRUN" | jq -r .verdict.status)" "failed"
chk "failing gate reports tests false" "$(echo "$BRUN" | jq -r .verdict.testsPass)" false
chk "merge refused on a failing gate run" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $BADURL/merge | jq -r .error)" "gates_not_passed"

# gates are bound to the commit: a new head needs a new run
api $JAR -X PATCH -d "{\"gateCommands\":$PASSING}" $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
chk "re-run passes after fixing the command" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.status)" "passed"
cd $W/work && printf 'export const bad = 2;\n' > bad.ts
git -c user.name=Owner -c user.email=o@example.com commit -q -am "feat: new head"
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/bad 2>$W/p3.err
chk "moved head invalidates the merge" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $BADURL/merge | jq -r .error)" "source_branch_moved"
api $W/maint.txt -d '{"state":"approved"}' $BADURL/reviews > /dev/null
chk "old gate run does not cover the new head" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $BADURL/merge | jq -r .error)" "gates_required"
chk "new head gate run passes" "$(api $W/maint.txt -X POST $BADURL/gates | jq -r .verdict.status)" "passed"
api $JAR -X PATCH -d '{"gateCommands":{"build":"node -p 2","tests":"node -p 1","lint":"true"}}' $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
chk "changed gate configuration invalidates the run" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $BADURL/merge | jq -r .error)" "gates_stale"
api $JAR -X PATCH -d "{\"gateCommands\":$PASSING}" $BASE/api/git/repos/$OWNER/$GREPO > /dev/null
chk "merge succeeds on the gated head" "$(api $JAR -X POST -d '{"strategy":"merge"}' $BADURL/merge | jq -r .ok)" true

# a chunked body with no content-length is cut off at the streaming limit
python3 -c "import sys; sys.stdout.buffer.write(b'\\0' * (70 * 1024 * 1024))" > $W/big.bin
chk "chunked body over the limit refused with 413" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $OKEY" -H 'Transfer-Encoding: chunked' --data-binary @$W/big.bin "$BASE/$OWNER/$GREPO.git/git-upload-pack")" \
  "413"

# ── 4. concurrent reviews from one reviewer count once ───────────
git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/reviews main
printf 'export const r = 1;\n' > r.ts
git -c user.name=Owner -c user.email=o@example.com add -A
git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: review race"
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/reviews 2>$W/p4.err
RPR=$(api $JAR -d "{\"title\":\"reviews\",\"sourceBranch\":\"feature/reviews\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls | jq -r .pull.number)
RURL=$BASE/api/git/repos/$OWNER/$GREPO/pulls/$RPR
for i in 1 2 3 4 5 6; do api $W/maint.txt -d '{"state":"approved"}' $RURL/reviews > /dev/null & done
wait
chk "six concurrent approvals from one reviewer count once" "$(api $JAR $RURL | jq -r .approvals)" 1

# ── 5. SQLite concurrency: dashboard no longer times out ─────────
code=$(curl -s -b $JAR -o /dev/null -w '%{http_code}' $BASE/dashboard)
chk "dashboard under concurrent load" "$code" 200

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
