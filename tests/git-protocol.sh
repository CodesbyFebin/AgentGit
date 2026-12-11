#!/bin/bash
# Native Git hosting acceptance test — real client, real objects, real auth.
#   BASE=http://127.0.0.1:3000 bash tests/git-protocol.sh
set -u
BASE=${BASE:-http://127.0.0.1:3000}
GHOST=${BASE#http://}   # host:port for git remotes, so BASE=… works everywhere
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
ROOT=$(cd "$(dirname "$0")/.." && pwd)   # project root, wherever the suite lives
JAR=$WORK/cookies.txt
pass=0; fail=0
chk() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2' want '$3')"; fail=$((fail+1)); fi; }

for i in $(seq 1 40); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/ 2>/dev/null)" = "200" ] && break
  sleep 1
done

SUF=$(date +%s)
PUB="pub-$SUF"; PRIV="priv-$SUF"

curl -s -c $JAR -H 'content-type: application/json' \
  -d '{"email":"owner@agentgit.local","password":"agentgit12345"}' $BASE/api/auth/login > /dev/null
OWNER=$(curl -s -b $JAR $BASE/api/auth/me | jq -r .user.name | tr 'A-Z' 'a-z' | sed 's/ /-/g')
chk "owner handle derived" "$([ -n "$OWNER" ] && echo ok)" ok

KEY=$(curl -s -b $JAR -H 'content-type: application/json' -d "{\"name\":\"git-$SUF\",\"scopes\":[\"repo:read\",\"repo:write\"]}" $BASE/api/keys | jq -r .apiKey)

# ── public repository ────────────────────────────────────────────
curl -s -b $JAR -H 'content-type: application/json' \
  -d "{\"name\":\"$PUB\",\"description\":\"protocol test\",\"visibility\":\"public\"}" $BASE/api/git/repos > $WORK/create.json
chk "repo created" "$(jq -r .ok $WORK/create.json)" true
chk "bare repo on disk" "$([ -d "${AG_GIT_ROOT:-$ROOT/storage/git}/$OWNER/$PUB.git" ] && echo yes)" yes

cd $WORK
GIT_TERMINAL_PROMPT=0 git clone -q $BASE/$OWNER/$PUB.git pub 2>$WORK/clone.err
chk "anonymous clone of public repo" "$([ -d pub/.git ] && echo yes)" yes
chk "initial commit present" "$(cd pub && git log --oneline | wc -l | tr -d ' ')" 1
chk "README from server" "$(head -1 pub/README.md)" "# $OWNER/$PUB"

# push with a real key
cd pub
printf 'line one\n' > app.txt
git -c user.name="XFree" -c user.email="xfree.in@gmail.com" add -A
git -c user.name="XFree" -c user.email="xfree.in@gmail.com" commit -q -m "add app.txt"
HEAD1=$(git rev-parse HEAD)
GIT_TERMINAL_PROMPT=0 git push -q http://x:$KEY@$GHOST/$OWNER/$PUB.git main 2>$WORK/push.err
chk "authenticated push accepted" "$?" 0

# a second clone must see the pushed object
cd $WORK
GIT_TERMINAL_PROMPT=0 git clone -q $BASE/$OWNER/$PUB.git pub2 2>/dev/null
chk "second clone sees new commit" "$(cd pub2 && git rev-parse HEAD)" "$HEAD1"
chk "pushed file round-trips" "$(cat pub2/app.txt)" "line one"

# fetch after another commit
cd pub
printf 'line two\n' >> app.txt
git -c user.name="XFree" -c user.email="xfree.in@gmail.com" commit -q -am "extend app.txt"
HEAD2=$(git rev-parse HEAD)
GIT_TERMINAL_PROMPT=0 git push -q http://x:$KEY@$GHOST/$OWNER/$PUB.git main 2>/dev/null
cd $WORK/pub2 && GIT_TERMINAL_PROMPT=0 git fetch -q origin 2>/dev/null
chk "fetch pulls new commit" "$(git rev-parse origin/main)" "$HEAD2"
chk "history length after two pushes" "$(git rev-list --count origin/main)" 3

# ── private repository ───────────────────────────────────────────
curl -s -b $JAR -H 'content-type: application/json' \
  -d "{\"name\":\"$PRIV\",\"visibility\":\"private\"}" $BASE/api/git/repos > /dev/null
cd $WORK
GIT_TERMINAL_PROMPT=0 git clone -q $BASE/$OWNER/$PRIV.git priv-anon 2>$WORK/priv.err
chk "anonymous clone of private repo refused" "$([ $? -ne 0 ] && echo refused)" refused
chk "refusal asks for credentials" "$(grep -ci 'could not read\|authentication\|401\|403' $WORK/priv.err)" 1
GIT_TERMINAL_PROMPT=0 git clone -q http://x:$KEY@$GHOST/$OWNER/$PRIV.git priv-auth 2>/dev/null
chk "key clone of private repo works" "$([ -d priv-auth/.git ] && echo yes)" yes

# ── a different user cannot push ─────────────────────────────────
curl -s -c $WORK/intruder.txt -H 'content-type: application/json' \
  -d "{\"email\":\"intruder-$SUF@example.com\",\"password\":\"intruder12345\",\"name\":\"Intruder\"}" $BASE/api/auth/signup > /dev/null
IKEY=$(curl -s -b $WORK/intruder.txt -H 'content-type: application/json' -d '{"name":"intruder","scopes":["repo:read","repo:write"]}' $BASE/api/keys | jq -r .apiKey)
cd $WORK/pub
printf 'malicious\n' > evil.txt
git -c user.name="Intruder" -c user.email="i@example.com" add -A
git -c user.name="Intruder" -c user.email="i@example.com" commit -q -m "intruder commit"
GIT_TERMINAL_PROMPT=0 git push -q http://x:$IKEY@$GHOST/$OWNER/$PUB.git main 2>$WORK/intruder.err
chk "foreign key cannot push" "$([ $? -ne 0 ] && echo denied)" denied
chk "server still at previous head" "$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$PUB | jq -r .repo.headCommit)" "$HEAD2"

# ── receipts bind to commits ─────────────────────────────────────
REC=$(curl -s -b $JAR $BASE/api/git/repos/$OWNER/$PUB/receipts)
N=$(echo "$REC" | jq '.receipts | length')
chk "one receipt per pushed ref update" "$([ "$N" -ge 2 ] && echo yes)" yes
chk "receipt schema" "$(echo "$REC" | jq -r '.receipts[0].receiptJson' | jq -r .schema)" "agentgit.receipt.v1"
chk "receipt commit matches head" "$(echo "$REC" | jq -r '.receipts[0].newCommit')" "$HEAD2"
RID=$(echo "$REC" | jq -r '.receipts[0].id')
V=$(curl -s -b $JAR -X POST $BASE/api/git/repos/$OWNER/$PUB/receipts/$RID/verify)
chk "signature valid" "$(echo "$V" | jq -r .verification.signatureValid)" true
chk "commit digest matches repo" "$(echo "$V" | jq -r .verification.commitMatchesRepo)" true
chk "receipt verifies" "$(echo "$V" | jq -r .verification.verified)" true

# tamper with the stored evidence, then verify again
cd "$ROOT" && bun tests/tamper.ts "$RID" > /dev/null 2>&1
V2=$(curl -s -b $JAR -X POST $BASE/api/git/repos/$OWNER/$PUB/receipts/$RID/verify)
chk "tampered receipt detected" "$(echo "$V2" | jq -r .verification.verified)" false
chk "tamper reason reported" "$(echo "$V2" | jq -r '.verification.reasons | join(",")')" "signature_invalid"

# break the commit binding on a pristine receipt, without touching the signature
RID2=$(echo "$REC" | jq -r '.receipts[1].id')
cd "$ROOT" && bun tests/tamper.ts "$RID2" digest > /dev/null 2>&1
V3=$(curl -s -b $JAR -X POST $BASE/api/git/repos/$OWNER/$PUB/receipts/$RID2/verify)
chk "digest tamper detected" "$(echo "$V3" | jq -r .verification.commitMatchesRepo)" false
chk "digest tamper flagged" "$(echo "$V3" | jq -r '.verification.reasons | contains(["commit_digest_mismatch"])')" true

echo "----- $pass passed, $fail failed -----"
[ "$fail" -eq 0 ]
