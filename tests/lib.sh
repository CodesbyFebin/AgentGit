#!/usr/bin/env bash
# Shared fixtures for the suites.
#
# gates_fixture <jar> <key> <owner> <repoName> [pass|fail]
#   Creates a private repo, sets its gate commands, pushes one commit to main
#   and runs the server's gates on it. Prints: <repo> <commit> <gateRunId>
gates_fixture() {
  local jar=$1 key=$2 owner=$3 name=$4 mode=${5:-pass}
  local base ghost cmds
  base=${BASE:-http://127.0.0.1:3000}
  ghost=${base#http://}
  if [ "$mode" = "fail" ]; then
    cmds='{"build":"node -p 1","tests":"exit 3","lint":"true"}'
  else
    cmds='{"build":"node -p 1","tests":"node -p 1","lint":"true"}'
  fi
  curl -s -b "$jar" -H 'content-type: application/json' \
    -d "{\"name\":\"$name\",\"visibility\":\"private\"}" "$base/api/git/repos" > /dev/null
  curl -s -b "$jar" -X PATCH -H 'content-type: application/json' \
    -d "{\"gateCommands\":$cmds}" "$base/api/git/repos/$owner/$name" > /dev/null
  local dir commit run
  dir=$(mktemp -d)
  if ! git clone -q "http://x:$key@$ghost/$owner/$name.git" "$dir" 2>/dev/null; then
    ( cd "$dir" && git init -q . )
  fi
  ( cd "$dir" && git -c user.name=Gate -c user.email=gate@example.test commit -q --allow-empty -m "gate fixture" \
    && git push -q "http://x:$key@$ghost/$owner/$name.git" HEAD:refs/heads/main 2>/dev/null )
  commit=$(cd "$dir" && git rev-parse HEAD)
  rm -rf "$dir"
  run=$(curl -s -b "$jar" -H 'content-type: application/json' -d "{\"commit\":\"$commit\"}" \
    "$base/api/git/repos/$owner/$name/gates" | jq -r .run.id)
  echo "$name $commit $run"
}
