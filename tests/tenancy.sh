#!/usr/bin/env bash
set -euo pipefail
base=${BASE:-http://127.0.0.1:3000}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

a="$work/a"
b="$work/b"
suffix=$(date +%s)-$$
json() { curl -fsS -b "$1" -c "$1" -H 'content-type: application/json' "${@:2}"; }
status() { curl -sS -o "$work/result" -w '%{http_code}' "$@"; }

for account in a b; do
  json "$work/$account" -d "{\"email\":\"$account-$suffix@example.test\",\"password\":\"test-password-42\"}" "$base/api/auth/signup" |
    jq -e '.ok' > /dev/null
done

repo_a=$(json "$a" "$base/api/repos" | jq -er '.repos[0].id')
repo_b=$(json "$b" "$base/api/repos" | jq -er '.repos[0].id')
[[ "$repo_a" != "$repo_b" ]]
agent_a=$(json "$a" -d "{\"handle\":\"tenant-a-$suffix\"}" "$base/api/agents")
agent_id=$(jq -er '.agent.id' <<< "$agent_a")
key=$(jq -er '.apiKey' <<< "$agent_a")
task_id=$(json "$a" -d '{"title":"Tenant A task","spec":"Private sample work"}' "$base/api/tasks" | jq -er '.task.id')

[[ $(status -b "$b" "$base/api/tasks/$task_id") == 404 ]]
[[ $(status -b "$b" -H 'content-type: application/json' -d "{\"title\":\"Invalid\",\"spec\":\"Invalid\",\"repoId\":\"$repo_a\"}" "$base/api/tasks") == 404 ]]
[[ $(status -b "$b" -H 'content-type: application/json' -d "{\"agentId\":\"$agent_id\"}" "$base/api/tasks/$task_id/claim") == 404 ]]
[[ $(status -H "authorization: Bearer $key" -X POST "$base/api/keys") == 403 ]]
[[ $(status -H "authorization: Bearer $key" "$base/api/git/repos") == 403 ]]

claim=$(curl -fsS -H "authorization: Bearer $key" -X POST "$base/api/tasks/$task_id/claim")
lease_id=$(jq -er '.lease.id' <<< "$claim")
lease_token=$(jq -er '.lease.token' <<< "$claim")
[[ $(status -b "$b" -X DELETE -H "x-lease-token: $lease_token" "$base/api/leases/$lease_id") == 404 ]]
[[ $(status -H "authorization: Bearer $key" -H 'content-type: application/json' -d '{"output":"explicit verdicts required"}' "$base/api/tasks/$task_id/submit") == 400 ]]
export BASE="${BASE:-$base}"
. "$(dirname "$0")/lib.sh"
repo_key=$(json "$a" -d "{\"name\":\"tenancy-gate-$suffix\",\"scopes\":[\"repo:read\",\"repo:write\"]}" "$base/api/keys" | jq -er .apiKey)
read _ _ grun <<< "$(gates_fixture "$a" "$repo_key" "a-$suffix" "tenancy-gate-$suffix" fail)"
receipt=$(curl -fsS -H "authorization: Bearer $key" -H 'content-type: application/json'   -d "{\"code\":\"private sample code\",\"output\":\"private sample output\",\"leaseToken\":\"$lease_token\",\"gateRunId\":\"$grun\",\"gates\":{\"build\":true,\"testsPass\":false,\"lintClean\":true,\"apiStable\":true,\"sizeOk\":true,\"testNotWeakened\":true}}"   "$base/api/tasks/$task_id/submit")
jq -e '.pass == false' <<< "$receipt" > /dev/null
id=$(jq -er '.receiptId' <<< "$receipt")
leaf=$(jq -er '.leafHex' <<< "$receipt")
json "$a" "$base/api/receipts/$leaf" | jq -e '.verified and (.proof.gate_verdict.tests == false)' > /dev/null
json "$b" "$base/api/receipts" | jq -e '.count == 0' > /dev/null
[[ $(status -b "$b" "$base/api/receipts/$id") == 404 ]]
[[ $(status -b "$b" "$base/api/receipts/$leaf") == 404 ]]
[[ $(status "$base/api/gitagentic/chain") == 401 ]]
json "$a" -X POST "$base/api/gitagentic/seed" | jq -e '.seeded == 4' > /dev/null
json "$a" "$base/api/gitagentic/chain" | jq -e '.rootHex == "1dbe3ed77068eacf"' > /dev/null
json "$b" "$base/api/gitagentic/chain" | jq -e '.count == 0' > /dev/null
json "$a" -X POST "$base/api/gitagentic/reset" | jq -e '.deleted == 4' > /dev/null
json "$a" "$base/api/receipts" | jq -e '.count == 1 and .consistent' > /dev/null

native=$(json "$a" -d '{"name":"private-evidence"}' "$base/api/git/repos")
owner=$(jq -er '.repo.owner' <<< "$native")
jq -e '.repo | (has("privateKeyPem") or has("diskPath")) | not' <<< "$native" > /dev/null
native_path="$base/api/git/repos/$owner/private-evidence"
[[ $(status -b "$b" "$native_path") == 404 ]]
[[ $(status -b "$b" "$native_path/receipts") == 404 ]]
json "$a" "$native_path" | jq -e '.repo | (has("privateKeyPem") or has("diskPath")) | not' > /dev/null

for attempt in {1..22}; do
  bad_login=$(status -H 'content-type: application/json' -D "$work/headers"     -d "{\"email\":\"throttle-$suffix@example.test\",\"password\":\"wrong\"}" "$base/api/auth/login")
  [[ "$bad_login" == 429 ]] && break
done
[[ "$bad_login" == 429 ]]
grep -Eqi '^retry-after: [1-9][0-9]*' "$work/headers"
echo "PASS  Account-owned repositories, tasks, leases, evidence, demo isolation, key scopes, and login throttling"
