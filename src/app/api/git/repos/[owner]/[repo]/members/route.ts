/** GET/POST/DELETE /api/git/repos/:owner/:repo/members — RBAC membership. */
import { db } from "@/lib/db";
import { getGitRepo } from "@/lib/git/repos";
import { ROLES, listMembers, requireRole, roleFor, setMemberRole, type Role } from "@/lib/rbac";
import { record } from "@/lib/audit";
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
    return ok({ members: await listMembers(row.id), roles: ROLES });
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
    const actorId = principal.kind === "session" ? principal.user.id : principal.userId;
    const actorRole = await requireRole(row, actorId, "maintainer");

    const body = await readJson(req);
    const email = str(body.email).trim().toLowerCase();
    const role = str(body.role) || "reader";
    if (!(ROLES as readonly string[]).includes(role)) return fail("invalid_role", 400, { allowed: ROLES });
    const user = await db.user.findUnique({ where: { email } });
    if (!user) return fail("user_not_found", 404, { email });

    if (actorRole !== "admin" && (role === "admin" || await roleFor(row, user.id) === "admin")) {
      return fail("insufficient_role", 403);
    }
    const member = await setMemberRole(row.id, user.id, role as Role);
    await record({
      actorType: "user",
      actorId,
      action: "repo.member.add",
      target: `${row.owner}/${row.name}`,
      meta: { email, role },
    });
    return ok({ member });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const actorId = principal.kind === "session" ? principal.user.id : principal.userId;
    const actorRole = await requireRole(row, actorId, "maintainer");

    const userId = new URL(req.url).searchParams.get("userId") ?? "";
    if (!userId) return fail("userId_required", 400);
    if (actorRole !== "admin" && await roleFor(row, userId) === "admin") {
      return fail("insufficient_role", 403);
    }
    await db.repoMember.deleteMany({ where: { repoId: row.id, userId } });
    await record({ actorType: "user", actorId, action: "repo.member.remove", target: `${row.owner}/${row.name}`, meta: { userId } });
    return ok({ removed: true });
  } catch (e) {
    return handleError(e);
  }
}
