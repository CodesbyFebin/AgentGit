/**
 * POST /api/git/repos/:owner/:repo/gates — { commit } → run the repository's
 * build / test / lint commands against that commit and record the verdict.
 * The task-submission path requires one of these runs; the request body only
 * chooses the commit, never the outcome.
 */
import { getGitRepo } from "@/lib/git/repos";
import { GitError, git, repoPath } from "@/lib/git/store";
import { recordGateRun } from "@/lib/gates";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    if (!userId) return fail("user_required", 401);
    await requireRole(row, userId, "writer");

    const body = await readJson(req);
    const commit = str(body.commit).trim();
    if (!/^[0-9a-f]{40}$/.test(commit)) return fail("commit_required", 400);

    const exists = await git(["--git-dir", repoPath(row.owner, row.name), "cat-file", "-e", `${commit}^{commit}`]);
    if (exists.code !== 0) throw new GitError("commit_not_found", 404, commit);

    const { run, verdict } = await recordGateRun({ repo: row, commit });
    return ok({ run, verdict });
  } catch (e) {
    return handleError(e);
  }
}
