/** POST /api/git/repos/:owner/:repo/pulls/:number/close */
import { getGitRepo } from "@/lib/git/repos";
import { closePullRequest } from "@/lib/git/pullrequests";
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
    const pr = await closePullRequest(row, num(number, 0), userId);
    return ok({ pull: pr });
  } catch (e) {
    return handleError(e);
  }
}
