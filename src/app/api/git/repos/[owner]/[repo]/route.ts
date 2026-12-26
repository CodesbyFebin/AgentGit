/** GET/DELETE /api/git/repos/:owner/:repo — repository detail on disk. */
import { db } from "@/lib/db";
import { requireRole } from "@/lib/rbac";
import { parseGateCommands } from "@/lib/gates";
import { record } from "@/lib/audit";
import { readJson, str, num } from "@/lib/api";
import { logCommits, listTree } from "@/lib/git/store";
import { getGitRepo, getMemberRepo, publicRepo, repoDetail } from "@/lib/git/repos";
import { GitError, deleteRepo } from "@/lib/git/store";
import { fail, handleError, ok, requireAccount, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ owner: string; repo: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const userId = await requireAccount(req, "repo:read");
    const { owner, repo } = await params;
    const membership = await getMemberRepo(owner, repo, userId);
    if (!membership) return fail("repo_not_found", 404);
    const detail = await repoDetail(membership.repo);
    const commits = await logCommits(owner, repo, `refs/heads/${detail.repo.defaultBranch}`, 20);
    const tree = await listTree(owner, repo, `refs/heads/${detail.repo.defaultBranch}`);
    return ok({ ...detail, commits, tree });
  } catch (e) {
    if (e instanceof GitError) return fail(e.code, e.status, e.message);
    return handleError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "admin");
    await deleteRepo(row.owner, row.name);
    await db.gitRepo.delete({ where: { id: row.id } });
    return ok({ deleted: true });
  } catch (e) {
    return handleError(e);
  }
}

/** PATCH /api/git/repos/:owner/:repo — description, visibility, branch policy. */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "admin");

    const body = await readJson(req);
    const visibility = str(body.visibility);
    const updated = await db.gitRepo.update({
      where: { id: row.id },
      data: {
        description: str(body.description) || undefined,
        visibility: visibility === "public" || visibility === "private" ? visibility : undefined,
        protectedBranches:
          typeof body.protectedBranches === "string"
            ? body.protectedBranches.split(",").map((b) => b.trim()).filter(Boolean).join(",")
            : undefined,
        requiredApprovals: body.requiredApprovals !== undefined ? Math.max(0, Math.min(10, num(body.requiredApprovals, row.requiredApprovals))) : undefined,
        gateCommands: body.gateCommands !== undefined ? JSON.stringify(parseGateCommands(body.gateCommands)) : undefined,
      },
    });
    await record({
      actorType: "user",
      actorId: userId,
      action: "repo.policy.update",
      target: `${row.owner}/${row.name}`,
      meta: { protectedBranches: updated.protectedBranches, requiredApprovals: updated.requiredApprovals, visibility: updated.visibility },
    });
    return ok({ repo: publicRepo(updated) });
  } catch (e) {
    return handleError(e);
  }
}
