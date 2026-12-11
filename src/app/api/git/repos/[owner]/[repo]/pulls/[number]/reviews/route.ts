/** POST /api/git/repos/:owner/:repo/pulls/:number/reviews — approve or request changes. */
import { getGitRepo } from "@/lib/git/repos";
import { addReview } from "@/lib/git/pullrequests";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, num, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const runtime = "nodejs";

const STATES = ["approved", "changes_requested", "commented"] as const;

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string; number: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo, number } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    if (!userId) return fail("user_required", 401);
    await requireRole(row, userId, "reader");

    const body = await readJson(req);
    const state = str(body.state);
    if (!(STATES as readonly string[]).includes(state)) return fail("invalid_state", 400, { allowed: STATES });
    const review = await addReview({
      repo: row,
      number: num(number, 0),
      reviewerId: userId,
      state: state as (typeof STATES)[number],
      body: str(body.body),
    });
    return ok({ review });
  } catch (e) {
    return handleError(e);
  }
}
