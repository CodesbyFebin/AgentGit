/** GET /api/git/repos · POST /api/git/repos — real repositories on disk. */
import { db } from "@/lib/db";
import { createGitRepo, listGitRepos } from "@/lib/git/repos";
import { ownerHandle } from "@/lib/git/auth";
import { GitError } from "@/lib/git/store";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const principal = await requirePrincipal(req, "repo:read");
    const userId = principal.kind === "session" ? principal.user.id : principal.userId ?? undefined;
    return ok({ repos: await listGitRepos(userId) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, "repo:write");
    const body = await readJson(req);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    if (!userId) return fail("user_required", 401);
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) return fail("user_required", 401);

    const owner = str(body.owner).trim() || ownerHandle(user);
    const name = str(body.name).trim();
    if (!name) return fail("name_required", 400);

    const repo = await createGitRepo({
      owner,
      name,
      description: str(body.description) || undefined,
      visibility: str(body.visibility) === "public" ? "public" : "private",
      createdById: user.id,
      withReadme: body.withReadme !== false,
    });
    return ok({ repo });
  } catch (e) {
    if (e instanceof GitError) return fail(e.code, e.status, e.message);
    return handleError(e);
  }
}
