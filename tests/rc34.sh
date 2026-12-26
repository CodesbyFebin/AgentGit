#!/bin/bash
# RC3.4 regression suite: CycloneDX SBOM, DSSE attestation, offline verification.
#   BASE=http://127.0.0.1:3000 bash tests/rc34.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
W=$(mktemp -d); JAR=$W/owner.txt
trap 'rm -rf "$W"' EXIT
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }
api() { curl -s -b $1 -c $1 -H 'content-type: application/json' "${@:2}"; }
GATES='{"build":true,"testsPass":true,"lintClean":true,"apiStable":true,"sizeOk":true,"testNotWeakened":true}'

for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break; sleep 1; done

SUF=$(date +%s)
api $JAR -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
RKEY=$(api $JAR -d "{\"name\":\"rc34-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)

# ── CycloneDX SBOM ───────────────────────────────────────────────
node scripts/sbom.mjs $W/sbom.json 2>/dev/null
chk "sbom format" "$(jq -r .bomFormat $W/sbom.json)" "CycloneDX"
chk "sbom spec version" "$(jq -r .specVersion $W/sbom.json)" "1.5"
chk "sbom names the application" "$(jq -r .metadata.component.name $W/sbom.json)" "agentgit"
chk "sbom lists components" "$([ "$(jq -r '.components | length' $W/sbom.json)" -gt 50 ] && echo many)" many
chk "every component has a purl" "$(jq -r '[.components[] | select(.purl == null)] | length' $W/sbom.json)" 0
chk "sbom validates against the official CycloneDX 1.5 schema" "$(node scripts/validate-sbom.mjs $W/sbom.json | jq -r .valid)" true
chk "the schema matches its pinned sha256" "$(node scripts/validate-sbom.mjs $W/sbom.json | jq -r .schemaIntegrity)" true
jq 'del(.bomFormat)' $W/sbom.json > $W/sbom-bad.json
chk "an invalid sbom is rejected by the schema" "$(node scripts/validate-sbom.mjs $W/sbom-bad.json | jq -r .valid)" false
cp -r schemas/cyclonedx $W/schemas && printf ' ' >> $W/schemas/bom-1.5.schema.json
chk "a modified schema fails its pinned checksum" "$(node scripts/validate-sbom.mjs $W/sbom.json --schema $W/schemas/bom-1.5.schema.json | jq -r .schemaIntegrity)" false
chk "sbom has no duplicate purls" "$(jq -r '([.components[].purl] | length) == ([.components[].purl] | unique | length)' $W/sbom.json)" true

# ── a receipt to attest ──────────────────────────────────────────
. "$(dirname "$0")/lib.sh"
read _ _ GRUN <<< "$(gates_fixture $JAR "$RKEY" "$OWNER" "rc34-gate-$SUF" pass)"
AG=$(api $JAR -d "{\"handle\":\"rc34-agent-$SUF\",\"model\":\"qwen3:8b\"}" $BASE/api/agents)
KEY=$(echo "$AG" | jq -r .apiKey)
TID=$(api $JAR -d "{\"repoSlug\":\"agentgit\",\"title\":\"rc34 attest $SUF\",\"spec\":\"attestation\",\"scope\":\"src/rc34/$SUF.ts\"}" $BASE/api/tasks | jq -r .task.id)
CLAIM=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d '{"ttlSeconds":300}' $BASE/api/tasks/$TID/claim)
TOK=$(echo "$CLAIM" | jq -r .lease.token)
SUB=$(curl -s -H "authorization: Bearer $KEY" -H 'content-type: application/json' -d "{\"output\":\"rc34 done\",\"leaseToken\":\"$TOK\",\"gateRunId\":\"$GRUN\",\"gates\":$GATES}" $BASE/api/tasks/$TID/submit)
LEAF=$(echo "$SUB" | jq -r .leafHex)
chk "receipt submitted" "$(echo "$SUB" | jq -r .pass)" true

# ── DSSE attestation over the receipt body ───────────────────────
ATT=$(api $JAR $BASE/api/receipts/$LEAF/attestation)
chk "attestation is a DSSE envelope" "$(echo "$ATT" | jq -r '.envelope.payloadType')" "application/vnd.agentgit.receipt.v2+json"
chk "attestation carries one signature" "$(echo "$ATT" | jq -r '.envelope.signatures | length')" 1
chk "attestation payload is the receipt body" "$(echo "$ATT" | jq -r '.envelope.payload | @base64d | fromjson | .schema')" "agentgit/receipt.v2"
chk "attestation payload names the commit" "$(echo "$ATT" | jq -r '.envelope.payload | @base64d | fromjson | .commit | length')" 40

FP=$(echo "$ATT" | jq -r .fingerprint)
echo "$ATT" | jq .envelope > $W/env.json
api $JAR $BASE/api/keys/signing | jq -r '.keys[] | select(.fingerprint == "'"$FP"'") | .publicKeyPem' > $W/key.pem
chk "envelope verifies offline with the pinned key" "$(node scripts/verify-dsse.mjs $W/env.json $W/key.pem --fingerprint $FP | jq -r .verified)" true
chk "envelope without a pin is labelled unpinned" "$(node scripts/verify-dsse.mjs $W/env.json $W/key.pem | jq -r .anchor)" "unpinned"
chk "strict mode refuses an unpinned envelope" "$(node scripts/verify-dsse.mjs $W/env.json $W/key.pem --require-anchor | jq -r .verified)" false
chk "a wrong pinned fingerprint is rejected" "$(node scripts/verify-dsse.mjs $W/env.json $W/key.pem --fingerprint $(printf 'f%.0s' $(seq 1 64)) | jq -r .verified)" false

jq '.payload = (.payload | @base64d | fromjson | .commit = "0000000000000000000000000000000000000000" | tostring | @base64)' $W/env.json > $W/env-bad.json
chk "a tampered envelope payload is rejected" "$(node scripts/verify-dsse.mjs $W/env-bad.json $W/key.pem | jq -r .verified)" false

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
