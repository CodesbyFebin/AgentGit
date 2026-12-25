/**
 * POST /api/git/repos/:owner/:repo/pulls/:number/gates
 *
 * Run the repository's configured build / test / lint commands against the
 * pull request's current source head. The verdict is produced by the server
 * executing the commands; nothing in the request body is trusted as a result.
 */
import { getGitRepo } from "@/lib/git/repos";
import { headCommit } from "@/lib/git/store";
import { recordGateRun } from "@/lib/gates";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, num, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string; number: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo, number } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    if (!userId) return fail("user_required", 401);
    await requireRole(row, userId, "writer");

    const pr = await db.pullRequest.findUnique({
      where: { repoId_number: { repoId: row.id, number: num(number, 0) } },
    });
    if (!pr) return fail("pull_request_not_found", 404);
    if (pr.status !== "open") return fail("pull_request_closed", 409);

    const head = await headCommit(row.owner, row.name, `refs/heads/${pr.sourceBranch}`);
    if (!head) return fail("source_branch_not_found", 404);

    const { run, verdict } = await recordGateRun({ repo: row, commit: head, pullId: pr.id });
    return ok({ run, verdict });
  } catch (e) {
    return handleError(e);
  }
}
