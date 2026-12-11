/**
 * Server-side branch protection, enforced by git itself.
 *
 * Every bare repository gets an `update` hook. The transport handler passes
 * the caller's role and the repository's protected-branch list in the
 * environment, so the decision is made inside the receive-pack transaction —
 * a client cannot bypass it by crafting a push, and a rejected update leaves
 * the repository untouched.
 */
import { chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export const UPDATE_HOOK = `#!/bin/sh
# AgentGit branch protection — generated, do not edit in place.
# argv: <refname> <old-sha> <new-sha>
ref="$1"
old="$2"
new="$3"

protected="$AG_PROTECTED_BRANCHES"
role="\${AG_ACTOR_ROLE:-anonymous}"
zero="0000000000000000000000000000000000000000"

case "$ref" in
  refs/heads/*) branch="\${ref#refs/heads/}" ;;
  *) exit 0 ;;
esac

[ -z "$protected" ] && exit 0

is_protected=0
IFS=","
for b in $protected; do
  b=$(echo "$b" | tr -d ' ')
  [ "$b" = "$branch" ] && is_protected=1
done
unset IFS

[ "$is_protected" = "1" ] || exit 0

case "$role" in
  admin|maintainer) ;;
  *)
    echo "protected branch '$branch': direct pushes require the maintainer role (caller is '$role')"
    echo "open a pull request instead"
    exit 1
    ;;
esac

# non-admins may not rewrite published history on a protected branch
if [ "$role" != "admin" ] && [ "$old" != "$zero" ]; then
  if ! git merge-base --is-ancestor "$old" "$new" >/dev/null 2>&1; then
    echo "protected branch '$branch': force-push rejected"
    exit 1
  fi
fi

exit 0
`;

export async function installUpdateHook(repoDir: string): Promise<void> {
  const hooksDir = path.join(repoDir, "hooks");
  await mkdir(hooksDir, { recursive: true });
  const file = path.join(hooksDir, "update");
  await writeFile(file, UPDATE_HOOK, "utf8");
  await chmod(file, 0o755);
}
