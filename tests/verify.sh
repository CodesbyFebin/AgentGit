#!/usr/bin/env bash
set -euo pipefail

work=$(mktemp -d)
server_pid=
cleanup() {
  if [[ -n "$server_pid" ]]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

export DATABASE_URL="file:$work/agentgit.db"
export AG_GIT_ROOT="$work/git"
export AG_RECEIPT_SECRET="$(openssl rand -hex 32)"
export NEXT_TELEMETRY_DISABLED=1
export AG_WRITE_RATE_LIMIT=1000
export BASE="http://127.0.0.1:${AG_TEST_PORT:-4317}"

bun run db:deploy
bun run build
bun run typecheck
bun run lint
bun run db:seed >"$work/seed.log" 2>&1 || { cat "$work/seed.log"; exit 1; }
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "${AG_TEST_PORT:-4317}" >"$work/server.log" 2>&1 &
server_pid=$!
for attempt in {1..45}; do
  curl -fsS "$BASE/" >/dev/null 2>&1 && break
  if ! kill -0 "$server_pid" 2>/dev/null || [[ "$attempt" -eq 45 ]]; then
    cat "$work/server.log"
    exit 1
  fi
  sleep 1
done

for suite in smoke tenancy git-protocol pull-requests security rc2 rc3; do
  if ! bash "tests/$suite.sh"; then
    cat "$work/server.log"
    exit 1
  fi
done
