#!/bin/bash
BASE=${BASE:-http://127.0.0.1:3000}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
JAR=$WORK/session
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got $2 want $3)"; fail=$((fail+1)); fi; }

for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/ || true)
  [ "$code" = "200" ] && break
  sleep 1
done

chk "landing page"        "$(curl -s -o /dev/null -w '%{http_code}' $BASE/)" 200
chk "login page"          "$(curl -s -o /dev/null -w '%{http_code}' $BASE/login)" 200
chk "dashboard redirects" "$(curl -s -o /dev/null -w '%{http_code}' $BASE/dashboard)" 307

LOGIN=$(curl -s -c $JAR -H 'content-type: application/json' -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login)
chk "login"               "$(echo "$LOGIN" | jq -r .ok)" true
chk "dashboard auth"      "$(curl -s -b $JAR -o /dev/null -w '%{http_code}' $BASE/dashboard)" 200
chk "dashboard body"      "$(curl -s -b $JAR $BASE/dashboard | grep -c 'live forge')" 1
chk "tasks page"          "$(curl -s -b $JAR -o /dev/null -w '%{http_code}' $BASE/dashboard/tasks)" 200
chk "receipts page"       "$(curl -s -b $JAR -o /dev/null -w '%{http_code}' $BASE/dashboard/receipts)" 200

SUF=$(date +%s)
AG=$(curl -s -b $JAR -H 'content-type: application/json' -d "{\"handle\":\"smoke-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY=$(echo "$AG" | jq -r .apiKey)
chk "agent + key minted"  "$(echo "$KEY" | cut -c1-4)" "agk_"
chk "key auth works"      "$(curl -s -H "authorization: Bearer $KEY" $BASE/api/tasks | jq -r .ok)" true
chk "bad key rejected"    "$(curl -s -o /dev/null -w '%{http_code}' -H 'authorization: Bearer agk_000000000000_000000000000000000000000000000000000000000000000' $BASE/api/tasks)" 401
chk "no auth rejected"    "$(curl -s -o /dev/null -w '%{http_code}' $BASE/api/tasks)" 401

OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
RKEY=$(curl -s -b $JAR -H 'content-type: application/json' -d "{\"name\":\"smoke-gate-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)
. "$(dirname "$0")/lib.sh"
read GREPO GCOMMIT GRUN <<< "$(gates_fixture $JAR "$RKEY" "$OWNER" "smoke-gate-$SUF" pass)"
chk "gate run for the submitted commit" "$([ ${#GRUN} -gt 5 ] && echo yes)" yes

TASK=$(curl -s -b $JAR -H 'content-type: application/json' -d '{"repoSlug":"agentgit","title":"smoke: rotate the signing key","spec":"# goal\nrotate AG_RECEIPT_SECRET and re-anchor.\n# gates\nbuild, tests.","scope":"src/lib/auth.ts","priority":1,"reward":10}' $BASE/api/tasks)
TID=$(echo "$TASK" | jq -r .task.id)
chk "task queued"         "$(echo "$TASK" | jq -r .ok)" true

CLAIM=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
chk "claim lease"         "$(echo "$CLAIM" | jq -r .task.status)" claimed
LID=$(echo "$CLAIM" | jq -r .lease.id)
LTOK=$(echo "$CLAIM" | jq -r .lease.token)
chk "lease ttl"           "$(echo "$CLAIM" | jq -r .lease.ttlSeconds)" 300

OV=$(curl -s -b $JAR -H 'content-type: application/json' -d '{"repoSlug":"agentgit","title":"smoke: overlapping scope","spec":"touches the same file","scope":"src/lib/auth.ts"}' $BASE/api/tasks)
OVID=$(echo "$OV" | jq -r .task.id)
chk "conflict on overlap" "$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$OVID/claim | jq -r .error)" lease_conflict

chk "renew lease"         "$(curl -s -X PATCH -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"ttlSeconds\":600,\"leaseToken\":\"$LTOK\"}" $BASE/api/leases/$LID | jq -r .lease.renewals)" 1

SUB=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"rotated AG_RECEIPT_SECRET, re-signed the chain head, 41 tests pass\",\"leaseToken\":\"$LTOK\",\"gateRunId\":\"$GRUN\",\"gates\":{\"build\":true,\"testsPass\":true,\"lintClean\":true,\"apiStable\":true,\"sizeOk\":true,\"testNotWeakened\":true}}" $BASE/api/tasks/$TID/submit)
LEAF=$(echo "$SUB" | jq -r .leafHex)
chk "submit → receipt"    "$(echo "$SUB" | jq -r .pass)" true
chk "leaf shape"          "$(echo "$LEAF" | grep -cE '^[0-9a-f]{16}$')" 1
chk "task done"           "$(curl -s -b $JAR $BASE/api/tasks/$TID | jq -r .task.status)" done
chk "submit after close"  "$(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"again\",\"leaseToken\":\"$LTOK\",\"gates\":{\"build\":true,\"testsPass\":true,\"lintClean\":true,\"apiStable\":true,\"sizeOk\":true,\"testNotWeakened\":true}}" $BASE/api/tasks/$TID/submit)" 409

CH=$(curl -s -b $JAR $BASE/api/receipts)
chk "chain consistent"    "$(echo "$CH" | jq -r .consistent)" true
chk "root 16 hex"         "$(echo "$CH" | jq -r .rootHex | grep -cE '^[0-9a-f]{16}$')" 1
chk "verify leaf"         "$(curl -s -b $JAR $BASE/api/receipts/$LEAF | jq -r .verified)" true
chk "proof.json"          "$(curl -s -b $JAR $BASE/api/receipts/$LEAF | jq -r .proof.schema)" "agenticgit/proof.v1"
chk "proof signature"     "$(curl -s -b $JAR $BASE/api/receipts/$LEAF | jq -r '.signature|length')" 64
chk "stats"               "$(curl -s -b $JAR $BASE/api/stats | jq -r .ok)" true
chk "gc"                  "$(curl -s -X POST -b $JAR $BASE/api/leases/gc | jq -r .ok)" true
chk "revoke key"          "$(curl -s -X DELETE -b $JAR $BASE/api/keys/$(curl -s -b $JAR $BASE/api/keys | jq -r '.keys[] | select(.name | startswith("smoke-")) | .id' | head -1) | jq -r .revoked)" true

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
