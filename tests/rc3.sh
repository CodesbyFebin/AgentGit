#!/bin/bash
# RC3 regression suite: receipt v2 — SHA-256 leaf, v2 chain link, Ed25519
# signature — with the v1 fields and historical receipts untouched.
#   BASE=http://127.0.0.1:3000 DATABASE_URL=file:/path/agentgit.db bash tests/rc3.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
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
AG=$(api $JAR -d "{\"handle\":\"rc3-agent-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY=$(echo "$AG" | jq -r .apiKey)

OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
RKEY=$(api $JAR -d "{\"name\":\"rc3-gate-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)
. "$(dirname "$0")/lib.sh"
read _ _ GRUN <<< "$(gates_fixture $JAR "$RKEY" "$OWNER" "rc3-gate-$SUF" pass)"

submit_one() {
  local title=$1
  local tid=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"$title $SUF\",\"spec\":\"v2 receipt\",\"scope\":\"src/rc3/$2-$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
  local claim=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$tid/claim)
  local tok=$(echo "$claim" | jq -r .lease.token)
  curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"$title done\",\"leaseToken\":\"$tok\",\"gateRunId\":\"$GRUN\",\"gates\":$GATES}" $BASE/api/tasks/$tid/submit
}

R1=$(submit_one "rc3 first" a)
LEAF1=$(echo "$R1" | jq -r .leafHex); RID1=$(echo "$R1" | jq -r .receiptId)
R2=$(submit_one "rc3 second" b)
LEAF2=$(echo "$R2" | jq -r .leafHex); RID2=$(echo "$R2" | jq -r .receiptId)

V1=$(api $JAR $BASE/api/receipts/$LEAF1)
chk "receipt v2 present" "$(echo "$V1" | jq -r .v2.version)" 2
chk "receipt v2 verified" "$(echo "$V1" | jq -r .v2.verified)" true
chk "sha256 leaf recomputes" "$(echo "$V1" | jq -r .v2.leafMatches)" true
chk "ed25519 signature valid" "$(echo "$V1" | jq -r .v2.signatureValid)" true
chk "v1 proof still verifies" "$(echo "$V1" | jq -r .verified)" true
chk "v1 leaf still 16 hex" "$(echo "$V1" | jq -r '.proof.merkle_leaf | length')" 16
chk "v1 proof schema unchanged" "$(echo "$V1" | jq -r .proof.schema)" "agenticgit/proof.v1"

V2=$(api $JAR $BASE/api/receipts/$LEAF2)
chk "second receipt chains to the first" "$(echo "$V2" | jq -r .v2.chainLinked)" true
chk "second receipt verified" "$(echo "$V2" | jq -r .v2.verified)" true

if [ -z "$DB" ]; then
  echo "SKIP  tamper and legacy checks (DATABASE_URL not set)"
else
  # a historical v1 row (no v2 fields) still passes the v1 proof and reports v2 absent
  sql "UPDATE \"Receipt\" SET version=1, sha256Leaf=NULL, prevSha256=NULL, ed25519Sig=NULL, signerKeyId=NULL WHERE id=$RID2"
  L=$(api $JAR $BASE/api/receipts/$LEAF2)
  chk "legacy v1 row still verifies" "$(echo "$L" | jq -r .verified)" true
  chk "legacy row reports v2 absent" "$(echo "$L" | jq -r '.v2.reasons | join(",")')" "v2_absent"

  sql "UPDATE \"Receipt\" SET \"commit\"='$(printf 'a%.0s' $(seq 1 40))' WHERE id=$RID1"
  T=$(api $JAR $BASE/api/receipts/$LEAF1)
  chk "tampered commit fails v2" "$(echo "$T" | jq -r .v2.verified)" false
  chk "tamper names the leaf and signature" "$(echo "$T" | jq -r '.v2.reasons | join(",")')" "sha256_leaf_mismatch,ed25519_signature_invalid"
fi

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
