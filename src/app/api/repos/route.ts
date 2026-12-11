/** GET /api/repos · POST /api/repos — repositories that own tasks. */
import { ensureRepo, listRepos } from "@/lib/forge";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    return ok({ repos: await listRepos() });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    await requirePrincipal(req, "tasks:write");
    const body = await readJson(req);
    const name = str(body.name).trim();
    if (!name) return fail("name_required", 400);
    const repo = await ensureRepo({ name, slug: str(body.slug) || undefined, defaultBranch: str(body.defaultBranch) || undefined });
    return ok({ repo });
  } catch (e) {
    return handleError(e);
  }
}
