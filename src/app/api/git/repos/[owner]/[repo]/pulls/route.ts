/** GET/POST /api/git/repos/:owner/:repo/pulls — the review queue. */
import { getGitRepo } from "@/lib/git/repos";
import { createPullRequest, listPullRequests } from "@/lib/git/pullrequests";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ owner: string; repo: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "repo:read");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "reader");
    const url = new URL(req.url);
    return ok({ pulls: await listPullRequests(row.id, url.searchParams.get("status") ?? undefined) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "writer");

    const body = await readJson(req);
    const pr = await createPullRequest({
      repo: row,
      title: str(body.title),
      body: str(body.body),
      sourceBranch: str(body.sourceBranch),
      targetBranch: str(body.targetBranch) || row.defaultBranch,
      authorId: userId,
      authorAgentId: principal.kind === "key" ? principal.agentId : null,
    });
    return ok({ pull: pr });
  } catch (e) {
    return handleError(e);
  }
}
