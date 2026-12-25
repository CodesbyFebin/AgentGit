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

# ── RC3.2: signing-key lifecycle, pinned trust anchor, offline verifier ──
KEYS=$(api $JAR $BASE/api/keys/signing)
OLDKID=$(echo "$KEYS" | jq -r '.keys[0].id')
OLDFP=$(echo "$KEYS" | jq -r '.keys[0].fingerprint')
chk "signing key listed with a sha256 fingerprint" "$([ ${#OLDFP} -eq 64 ] && echo yes)" yes

# a receipt signed by the key that is about to be retired
R4=$(submit_one "rc3 retired" e)
LEAF4=$(echo "$R4" | jq -r .leafHex)

api $JAR -X POST $BASE/api/keys/signing > $W/rotated.json
NEWKID=$(jq -r '.keys[] | select(.active) | .id' $W/rotated.json)
NEWPEM=$(jq -r '.keys[] | select(.active) | .publicKeyPem' $W/rotated.json)
NEWFP=$(jq -r '.keys[] | select(.active) | .fingerprint' $W/rotated.json)
chk "rotation mints a new active key" "$([ "$NEWKID" != "$OLDKID" ] && echo new)" new
chk "the old key is retired, not revoked" "$(jq -r --arg id "$OLDKID" '.keys[] | select(.id==$id) | (.retiredAt != null and .revokedAt == null)' $W/rotated.json)" true

R3=$(submit_one "rc3 rotated" c)
LEAF3=$(echo "$R3" | jq -r .leafHex); RID3=$(echo "$R3" | jq -r .receiptId)
chk "receipt after rotation is signed by the new key" "$(api $JAR $BASE/api/receipts/$LEAF3 | jq -r .v2.signer.keyId)" "$NEWKID"
chk "receipt after rotation verifies" "$(api $JAR $BASE/api/receipts/$LEAF3 | jq -r .v2.verified)" true
chk "retired key still verifies older receipts" "$(api $JAR $BASE/api/receipts/$LEAF4 | jq -r .v2.verified)" true

# evidence bound into the signed body: fence, gate run, policy digest
EV=$(api $JAR $BASE/api/receipts/$LEAF3 | jq -c '.v2.body | {fence, gate_run_id, policy_digest}')
chk "v2 body binds the lease fence" "$(echo "$EV" | jq -r '.fence > 0')" true
chk "v2 body binds the gate run id" "$(echo "$EV" | jq -r '.gate_run_id | length > 5')" true
chk "v2 body binds the gate policy digest" "$(echo "$EV" | jq -r '.policy_digest | length')" 64

# offline verifier: body + signature + pinned public key, no server
api $JAR $BASE/api/receipts/$LEAF3 | jq '{body: .v2.body, signature: .v2.signature}' > $W/offline.json
printf '%s\n' "$NEWPEM" > $W/key.pem
chk "offline verifier accepts the receipt" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem --fingerprint $NEWFP | jq -r .verified)" true
chk "offline verifier rejects a wrong pinned fingerprint" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem --fingerprint $OLDFP | jq -r .verified)" false
jq '.body.commit = "0000000000000000000000000000000000000000"' $W/offline.json > $W/offline-bad.json
chk "offline verifier rejects a tampered body" "$(node scripts/verify-receipt.mjs $W/offline-bad.json $W/key.pem | jq -r .verified)" false

# revocation: a compromised key stops verifying
api $JAR -X POST $BASE/api/keys/signing/$OLDKID/revoke > /dev/null
chk "revoked key's receipts fail verification" "$(api $JAR $BASE/api/receipts/$LEAF4 | jq -r .v2.verified)" false
chk "revocation is reported" "$(api $JAR $BASE/api/receipts/$LEAF4 | jq -r '.v2.reasons | join(",") | contains("signer_revoked")')" true
chk "receipts from the active key still verify" "$(api $JAR $BASE/api/receipts/$LEAF3 | jq -r .v2.verified)" true

# ── anchor semantics: pinned vs unpinned ─────────────────────────
chk "unpinned verification is labelled unpinned" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem | jq -r .anchor)" unpinned
chk "unpinned verification is not a trusted anchor" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem | jq -r .anchorTrusted)" false
chk "strict mode refuses an unpinned key" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem --require-anchor | jq -r .verified)" false
chk "pinned key is a trusted anchor" "$(node scripts/verify-receipt.mjs $W/offline.json $W/key.pem --fingerprint $NEWFP | jq -r .anchorTrusted)" true

# ── tampering with signed evidence breaks the signature ──────────
for field in fence gate_run_id policy_digest; do
  jq --arg f "$field" '.body[$f] = (if (.body[$f] | type) == "number" then 999999 else "tampered" end)' $W/offline.json > $W/offline-$field.json
  chk "tampered $field is rejected" "$(node scripts/verify-receipt.mjs $W/offline-$field.json $W/key.pem | jq -r .verified)" false
done

# ── unauthorised key administration ──────────────────────────────
chk "an agent key cannot rotate signing keys" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $KEY" $BASE/api/keys/signing)" 403
chk "an agent key cannot revoke a signing key" "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $KEY" $BASE/api/keys/signing/$NEWKID/revoke)" 403
api $W/other.txt -d "{\"email\":\"other-$SUF@example.com\",\"password\":\"password12345\",\"name\":\"other\"}" $BASE/api/auth/signup > /dev/null
chk "another account cannot revoke this key" "$(api $W/other.txt -X POST $BASE/api/keys/signing/$NEWKID/revoke | jq -r .error)" "signing_key_not_found"

# ── concurrent rotation leaves exactly one active key ────────────
for i in 1 2 3 4; do api $JAR -X POST $BASE/api/keys/signing > /dev/null & done
wait
chk "concurrent rotation leaves one active key" "$(api $JAR $BASE/api/keys/signing | jq -r '[.keys[] | select(.active)] | length')" 1

if [ -z "$DB" ]; then
  echo "SKIP  cross-account signer check (DATABASE_URL not set)"
else
  # a receipt pointing at a key that belongs to another account is not trusted
  sql "INSERT INTO \"SigningKey\" (id, ownerId, algorithm, publicKeyPem, privateKeyPem, createdAt) SELECT 'sk-other-$SUF', 'other-account-$SUF', algorithm, publicKeyPem, privateKeyPem, createdAt FROM \"SigningKey\" WHERE id='$NEWKID'"
  sql "UPDATE \"Receipt\" SET signerKeyId='sk-other-$SUF' WHERE id=$RID3"
  chk "a key from another account is not trusted" "$(api $JAR $BASE/api/receipts/$LEAF3 | jq -r .v2.verified)" false
  chk "cross-account signer is named" "$(api $JAR $BASE/api/receipts/$LEAF3 | jq -r '.v2.reasons | join(",") | contains("signer_not_trusted")')" true
fi

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
