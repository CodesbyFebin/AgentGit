#!/bin/bash
# RBAC + branch protection + pull request merge engine, against real Git.
#   BASE=http://127.0.0.1:3000 bash tests/pull-requests.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
GHOST=${BASE#http://}   # host:port for git remotes, so BASE=… works everywhere
W=$(mktemp -d); JAR=$W/owner.txt
trap 'rm -rf "$W"' EXIT
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }
api() { curl -s -b $1 -c $1 -H 'content-type: application/json' "${@:2}"; }

for i in $(seq 1 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break; sleep 1; done

SUF=$(date +%s); REPO="rbac-$SUF"
api $JAR -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
OKEY=$(api $JAR -d "{\"name\":\"own-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)
api $JAR -d "{\"name\":\"$REPO\",\"visibility\":\"private\"}" $BASE/api/git/repos > /dev/null
URL=$BASE/$OWNER/$REPO.git
GIT="GIT_TERMINAL_PROMPT=0"

# ── users: maintainer + writer ───────────────────────────────────
for u in maint writer; do
  api $W/$u.txt -d "{\"email\":\"$u-$SUF@example.com\",\"password\":\"password12345\",\"name\":\"$u\"}" $BASE/api/auth/signup > /dev/null
  api $W/$u.txt -d "{\"name\":\"$u-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey > $W/$u.key
done
MKEY=$(cat $W/maint.key); WKEY=$(cat $W/writer.key)
chk "add maintainer" "$(api $JAR -d "{\"email\":\"maint-$SUF@example.com\",\"role\":\"maintainer\"}" $BASE/api/git/repos/$OWNER/$REPO/members | jq -r .ok)" true
chk "add writer"     "$(api $JAR -d "{\"email\":\"writer-$SUF@example.com\",\"role\":\"writer\"}" $BASE/api/git/repos/$OWNER/$REPO/members | jq -r .ok)" true

# ── owner pushes a feature branch ────────────────────────────────
cd $W && eval $GIT git clone -q http://x:$OKEY@$GHOST/$OWNER/$REPO.git work && cd work
git -c user.name=Owner -c user.email=o@example.com checkout -q -b feature/auth
printf 'export const guard = true;\n' > auth.ts
git -c user.name=Owner -c user.email=o@example.com add -A
git -c user.name=Owner -c user.email=o@example.com commit -q -m "feat: add auth guard"
FEAT=$(git rev-parse HEAD)
eval $GIT git push -q http://x:$OKEY@$GHOST/$OWNER/$REPO.git feature/auth 2>$W/p1.err
chk "owner pushes feature branch" "$?" 0

HEAD_BEFORE=$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$REPO | jq -r .repo.headCommit)

# ── writer cannot push to the protected branch ───────────────────
git -c user.name=Writer -c user.email=w@example.com checkout -q main
printf 'writer change\n' > writer.txt
git -c user.name=Writer -c user.email=w@example.com add -A
git -c user.name=Writer -c user.email=w@example.com commit -q -m "writer: direct push attempt"
eval $GIT git push -q http://x:$WKEY@$GHOST/$OWNER/$REPO.git main 2>$W/w.err
chk "writer push to protected main rejected" "$([ $? -ne 0 ] && echo rejected)" rejected
chk "hook explains the rule" "$(grep -c 'protected branch' $W/w.err)" 1
chk "branch untouched by rejection" "$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$REPO | jq -r .repo.headCommit)" "$HEAD_BEFORE"

# ── reader cannot even authenticate for write ────────────────────
api $W/read.txt -d "{\"email\":\"reader-$SUF@example.com\",\"password\":\"password12345\",\"name\":\"reader\"}" $BASE/api/auth/signup > /dev/null
api $W/read.txt -d "{\"name\":\"reader-$SUF\"}" $BASE/api/keys | jq -r .apiKey > $W/read.key
api $JAR -d "{\"email\":\"reader-$SUF@example.com\",\"role\":\"reader\"}" $BASE/api/git/repos/$OWNER/$REPO/members > /dev/null
eval $GIT git push -q http://x:$(cat $W/read.key)@$GHOST/$OWNER/$REPO.git main 2>$W/r.err
chk "reader push rejected" "$([ $? -ne 0 ] && echo rejected)" rejected
eval $GIT git clone -q http://x:$(cat $W/read.key)@$GHOST/$OWNER/$REPO.git $W/reader-clone 2>/dev/null
chk "reader can clone private repo" "$([ -d $W/reader-clone/.git ] && echo yes)" yes

# ── pull request lifecycle ───────────────────────────────────────
PR=$(api $JAR -d "{\"title\":\"Add auth guard\",\"sourceBranch\":\"feature/auth\",\"targetBranch\":\"main\"}" $BASE/api/git/repos/$OWNER/$REPO/pulls)
NUM=$(echo "$PR" | jq -r .pull.number)
chk "pull request opened" "$(echo "$PR" | jq -r .ok)" true
chk "diff sees the file" "$(api $JAR $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM | jq -r '.diff.files[0].path')" "auth.ts"
chk "merge blocked without approval" "$(api $JAR -X POST -d '{"strategy":"merge"}' $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM/merge | jq -r .error)" "approvals_required"

chk "author cannot approve own PR" "$(api $JAR -d '{"state":"approved"}' $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM/reviews | jq -r .error)" "cannot_review_own_pull_request"
chk "maintainer approves" "$(api $W/maint.txt -d '{"state":"approved","body":"ship it"}' $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM/reviews | jq -r .ok)" true
chk "approvals counted" "$(api $JAR $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM | jq -r .approvals)" 1

MERGE=$(api $JAR -X POST -d '{"strategy":"merge"}' $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM/merge)
chk "merge succeeds" "$(echo "$MERGE" | jq -r .ok)" true
MSHA=$(echo "$MERGE" | jq -r .mergeSha)
chk "merge commit recorded" "$(echo "$MSHA" | grep -cE '^[0-9a-f]{40}$')" 1
chk "target branch moved to merge commit" "$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$REPO | jq -r .repo.headCommit)" "$MSHA"
chk "pull request marked merged" "$(api $JAR $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM | jq -r .pr.status)" merged
chk "re-merge refused" "$(api $JAR -X POST -d '{"strategy":"merge"}' $BASE/api/git/repos/$OWNER/$REPO/pulls/$NUM/merge | jq -r .error)" "pull_request_closed"

# clone again: the merged file is really in main
cd $W && rm -rf after && eval $GIT git clone -q http://x:$OKEY@$GHOST/$OWNER/$REPO.git after 2>/dev/null
chk "merged file present on main" "$(cat $W/after/auth.ts 2>/dev/null | head -1)" "export const guard = true;"
chk "merge has two parents" "$(cd $W/after && git rev-list --parents -n1 $MSHA | wc -w | tr -d ' ')" 3

# ── maintainer may push to the protected branch directly ─────────
cd $W/work && git -c user.name=Maint -c user.email=m@example.com pull -q --no-rebase http://x:$MKEY@$GHOST/$OWNER/$REPO.git main 2>/dev/null
printf 'maintainer patch\n' > maint.txt
git -c user.name=Maint -c user.email=m@example.com add -A
git -c user.name=Maint -c user.email=m@example.com commit -q -m "maintainer: direct patch"
eval $GIT git push -q http://x:$MKEY@$GHOST/$OWNER/$REPO.git main 2>$W/m.err
chk "maintainer push to protected main allowed" "$?" 0

# force-push on a protected branch is refused even for maintainers
git -c user.name=Maint -c user.email=m@example.com reset -q --hard HEAD~1
eval $GIT git push -q --force http://x:$MKEY@$GHOST/$OWNER/$REPO.git main 2>$W/f.err
chk "force-push on protected branch rejected" "$([ $? -ne 0 ] && echo rejected)" rejected

# ── evidence + audit ─────────────────────────────────────────────
chk "merge produced a receipt" "$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$REPO/receipts | jq -r '[.receipts[] | select(.newCommit=="'$MSHA'")] | length')" 1
chk "audit recorded the merge" "$(api $JAR $BASE/api/audit | jq -r '[.events[] | select(.action=="pull_request.merge")] | length > 0')" true
chk "audit recorded the push" "$(api $JAR $BASE/api/audit | jq -r '[.events[] | select(.action=="git.push")] | length > 0')" true

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
