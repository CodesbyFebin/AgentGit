#!/bin/bash
# RC1 security regression suite.
#   lease fencing tokens · scope normalisation · git body limits ·
#   distinct/commit-bound approvals · merge crash recovery · password hash bounds
#
#   BASE=http://127.0.0.1:3000 DATABASE_URL=file:/path/agentgit.db bash tests/security.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
GHOST=${BASE#http://}
W=$(mktemp -d); JAR=$W/owner.txt
trap 'rm -rf "$W"' EXIT
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }
api() { curl -s -b $1 -c $1 -H 'content-type: application/json' "${@:2}"; }
GATES='{"build":true,"testsPass":true,"lintClean":true,"apiStable":true,"sizeOk":true,"testNotWeakened":true}'
DB=""
if [ -n "${DATABASE_URL:-}" ]; then DB="${DATABASE_URL#file:}"; fi
sql() { python3 - "$DB" "$1" <<'PY'
import sqlite3, sys, time
db, query = sys.argv[1], sys.argv[2]
for attempt in range(40):
    try:
        con = sqlite3.connect(db, timeout=5)
        con.execute(query)
        con.commit()
        con.close()
        break
    except sqlite3.OperationalError as e:
        if "locked" not in str(e).lower() or attempt == 39:
            raise
        time.sleep(0.25)
PY
}

for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break; sleep 1; done

SUF=$(date +%s)
api $JAR -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
OKEY=$(api $JAR -d "{\"name\":\"rc1-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)

# ── 1. lease fencing ─────────────────────────────────────────────
AG=$(api $JAR -d "{\"handle\":\"rc1-agent-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY=$(echo "$AG" | jq -r .apiKey)
TASK=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc1: lease fencing $SUF\",\"spec\":\"fencing regression\",\"scope\":\"src/rc1/fence-$SUF.ts\"}" $BASE/api/tasks)
TID=$(echo "$TASK" | jq -r .task.id)
CLAIM=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
LID=$(echo "$CLAIM" | jq -r .lease.id); LTOK=$(echo "$CLAIM" | jq -r .lease.token)

chk "submit without lease token refused" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"x\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .error)" \
  "lease_token_required"
chk "submit with wrong lease token refused" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"x\",\"leaseToken\":\"00000000000000000000000000000000\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .error)" \
  "lease_token_invalid"

curl -s -X DELETE -H "authorization: Bearer $KEY" -H "x-lease-token: $LTOK" $BASE/api/leases/$LID > /dev/null
CLAIM2=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
LTOK2=$(echo "$CLAIM2" | jq -r .lease.token)
chk "re-claim issues a new token" "$([ "$LTOK" != "$LTOK2" ] && echo new)" new
chk "stale lease token refused on re-claim" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"stale worker\",\"leaseToken\":\"$LTOK\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .error)" \
  "lease_token_invalid"
. "$(dirname "$0")/lib.sh"
read _ _ GRUN <<< "$(gates_fixture $JAR "$OKEY" "$OWNER" "sec-gate-$SUF" pass)"
chk "current lease token accepted" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"fenced submit ok\",\"leaseToken\":\"$LTOK2\",\"gateRunId\":\"$GRUN\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit | jq -r .pass)" \
  "true"

# ── 2. scope normalisation ───────────────────────────────────────
chk "scope with .. rejected" \
  "$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc1: bad scope $SUF\",\"spec\":\"x\",\"scope\":\"src/../secrets.ts\"}" $BASE/api/tasks | jq -r .error)" \
  "invalid_scope"

TA=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc1: scope a $SUF\",\"spec\":\"x\",\"scope\":\"./src/rc1//scope-$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
TB=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc1: scope b $SUF\",\"spec\":\"x\",\"scope\":\"src/rc1/scope-$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
TC=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc1: scope c $SUF\",\"spec\":\"x\",\"scope\":\"src/rc1/\"}" $BASE/api/tasks | jq -r .task.id)
LEASEA=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TA/claim)
LID_A=$(echo "$LEASEA" | jq -r .lease.id)
chk "task a claimed" "$(echo "$LEASEA" | jq -r .ok)" true
chk "equivalent path collides" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TB/claim | jq -r .error)" \
  "lease_conflict"
chk "parent path collides" \
  "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TC/claim | jq -r .error)" \
  "lease_conflict"
curl -s -X DELETE -H "authorization: Bearer $KEY" -H "x-lease-token: $(echo "$LEASEA" | jq -r .lease.token)" $BASE/api/leases/$LID_A > /dev/null

# ── 3. git transport body limits ─────────────────────────────────
GREPO="rc1-$SUF"
api $JAR -d "{\"name\":\"$GREPO\",\"visibility\":\"private\"}" $BASE/api/git/repos > /dev/null
python3 - "$W/bomb.gz" <<'PY'
import gzip, sys
# 300 MiB of zeros compresses to a few hundred KiB: a classic gzip bomb.
open(sys.argv[1], "wb").write(gzip.compress(b"\0" * (300 * 1024 * 1024), 9))
PY
chk "gzip bomb refused with 413" \
  "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $OKEY" -H 'content-encoding: gzip' --data-binary @$W/bomb.gz "$BASE/$OWNER/$GREPO.git/git-upload-pack")" \
  "413"

# ── 4. approval bypass: distinct reviewers, bound to the commit ──
for u in m1 m2; do
  api $W/$u.txt -d "{\"email\":\"$u-$SUF@example.com\",\"password\":\"password12345\",\"name\":\"$u\"}" $BASE/api/auth/signup > /dev/null
  api $W/$u.txt -d "{\"name\":\"$u-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey > $W/$u.key
done
api $JAR -d "{\"email\":\"m1-$SUF@example.com\",\"role\":\"maintainer\"}" $BASE/api/git/repos/$OWNER/$GREPO/members > /dev/null
api $JAR -d "{\"email\":\"m2-$SUF@example.com\",\"role\":\"maintainer\"}" $BASE/api/git/repos/$OWNER/$GREPO/members > /dev/null
chk "policy: two approvals required" \
  "$(api $JAR -X PATCH -d '{"requiredApprovals":2}' $BASE/api/git/repos/$OWNER/$GREPO | jq -r .repo.requiredApprovals)" 2

GIT="GIT_TERMINAL_PROMPT=0"
cd $W && eval $GIT git clone -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git work && cd work
git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/rc1
printf 'export const rc1 = 1;\n' > rc1.ts
git -c user.name=Owner -c user.email=o@example.com add -A
git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: rc1"
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/rc1 2>$W/p.err
chk "feature branch pushed" "$?" 0

PR=$(api $JAR -d "{\"title\":\"RC1 approvals\",\"sourceBranch\":\"feature/rc1\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls)
NUM=$(echo "$PR" | jq -r .pull.number)
PRURL=$BASE/api/git/repos/$OWNER/$GREPO/pulls/$NUM
api $W/m1.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null
api $W/m1.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null
chk "repeated approvals count once" "$(api $JAR $PRURL | jq -r .approvals)" 1
chk "merge blocked with one distinct approver" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $PRURL/merge | jq -r .error)" "approvals_required"
api $W/m2.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null
chk "two distinct approvers counted" "$(api $JAR $PRURL | jq -r .approvals)" 2

# push a new commit to the source branch: the approvals were given on the old one
cd $W/work && printf 'export const rc1 = 2;\n' > rc1.ts
git -c user.name=Owner -c user.email=o@example.com commit -q -am "feat: rc1 v2"
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/rc1 2>$W/p2.err
chk "source head change flagged" "$(api $JAR $PRURL | jq -r .headMoved)" true
chk "merge refused after source moved" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $PRURL/merge | jq -r .error)" "source_branch_moved"
chk "approvals for the old head no longer count" "$(api $JAR $PRURL | jq -r .approvals)" 0
api $W/m1.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null
chk "one fresh approval is one approval" "$(api $JAR $PRURL | jq -r .approvals)" 1
api $W/m2.txt -d '{"state":"approved"}' $PRURL/reviews > /dev/null
chk "two fresh approvals on the new head" "$(api $JAR $PRURL | jq -r .approvals)" 2
chk "merge succeeds on the reviewed head" \
  "$(api $JAR -X POST -d '{"strategy":"merge"}' $PRURL/merge | jq -r .ok)" true

# ── 5. merge crash recovery (needs the database file) ────────────
if [ -z "$DB" ]; then
  echo "SKIP  crash recovery and password bounds (DATABASE_URL not set)"
else
  cd $W/work && git -c user.name=Owner -c user.email=o@example.com pull -q --no-rebase http://x:$OKEY@$GHOST/$OWNER/$GREPO.git main 2>/dev/null
  git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/crash
  printf 'export const crash = 1;\n' > crash.ts
  git -c user.name=Owner -c user.email=o@example.com add -A
  git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: crash case"
  CRASH=$(git rev-parse HEAD)
  eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/crash 2>$W/c.err
  BASEHEAD=$(git rev-parse main)
  CPR=$(api $JAR -d "{\"title\":\"crash recovery\",\"sourceBranch\":\"feature/crash\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls)
  CNUM=$(echo "$CPR" | jq -r .pull.number)

  # crash after the ref moved: the merge commit is on main, the row still says merging
  sql "UPDATE \"PullRequest\" SET status='merging', mergeSha='$CRASH', baseSha='$BASEHEAD', mergeStrategy='fast-forward' WHERE number=$CNUM AND repoId=(SELECT id FROM \"GitRepo\" WHERE name='$GREPO')"
  eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/crash:main 2>$W/c2.err
  chk "merge commit reached main" "$?" 0
  chk "reconcile finishes the merge" "$(api $JAR $BASE/api/git/repos/$OWNER/$GREPO/pulls/$CNUM | jq -r .pr.status)" "merged"
  chk "reconcile wrote the receipt once" \
    "$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$GREPO/receipts | jq -r '[.receipts[] | select(.newCommit=="'$CRASH'" and .ref=="refs/heads/main")] | length')" 1

  # crash before the ref moved: the row says merging, main never moved
  git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/noref main
  printf 'export const noref = 1;\n' > noref.ts
  git -c user.name=Owner -c user.email=o@example.com add -A
  git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: noref case"
  NREF=$(git rev-parse HEAD)
  eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$GREPO.git feature/noref 2>$W/n.err
  NPR=$(api $JAR -d "{\"title\":\"no ref move\",\"sourceBranch\":\"feature/noref\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$GREPO/pulls)
  NNUM=$(echo "$NPR" | jq -r .pull.number)
  sql "UPDATE \"PullRequest\" SET status='merging', mergeSha='$NREF', mergeStrategy='merge' WHERE number=$NNUM AND repoId=(SELECT id FROM \"GitRepo\" WHERE name='$GREPO')"
  chk "reconcile reopens an unfinished merge" "$(api $JAR $BASE/api/git/repos/$OWNER/$GREPO/pulls/$NNUM | jq -r .pr.status)" "open"

  # ── 6. password hashes with absurd scrypt cost are refused ─────
  HUGE="huge-$SUF@example.com"
  api $W/huge.txt -d "{\"email\":\"$HUGE\",\"password\":\"password12345\",\"name\":\"huge\"}" $BASE/api/auth/signup > /dev/null
  sql "UPDATE \"User\" SET passwordHash='scrypt\$1073741824\$8\$1\$$(printf '00%.0s' $(seq 1 16))\$$(printf '00%.0s' $(seq 1 64))' WHERE email='$HUGE'"
  chk "unbounded scrypt parameters rejected" \
    "$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d "{\"email\":\"$HUGE\",\"password\":\"password12345\"}" $BASE/api/auth/login)" 401
fi

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
