/** GET /api/git/repos/:owner/:repo/pulls/:number — diff, reviews, merge state. */
import { getGitRepo } from "@/lib/git/repos";
import { pullDetail } from "@/lib/git/pullrequests";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, num, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ owner: string; repo: string; number: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:read");
    const { owner, repo, number } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "reader");
    return ok(await pullDetail(row, num(number, 0)));
  } catch (e) {
    return handleError(e);
  }
}
