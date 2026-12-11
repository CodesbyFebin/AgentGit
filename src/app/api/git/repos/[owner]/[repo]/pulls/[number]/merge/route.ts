/** POST /api/git/repos/:owner/:repo/pulls/:number/merge — merge and anchor evidence. */
import { getGitRepo, syncMeta } from "@/lib/git/repos";
import { MERGE_STRATEGIES, mergePullRequest, type MergeStrategy } from "@/lib/git/pullrequests";
import { requireRole } from "@/lib/rbac";
import { db } from "@/lib/db";
import { fail, handleError, num, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const runtime = "nodejs";

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string; number: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo, number } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    if (!userId) return fail("user_required", 401);
    await requireRole(row, userId, "maintainer");

    const body = await readJson(req);
    const strategy = (str(body.strategy) || "merge") as MergeStrategy;
    if (!MERGE_STRATEGIES.includes(strategy)) return fail("invalid_strategy", 400, { allowed: MERGE_STRATEGIES });

    const user = await db.user.findUnique({ where: { id: userId } });
    const result = await mergePullRequest({
      repo: row,
      number: num(number, 0),
      actorId: userId,
      actorName: user?.name ?? user?.email ?? "AgentGit",
      actorEmail: user?.email ?? "agentgit@localhost",
      strategy,
    });
    await syncMeta(row.id);
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
