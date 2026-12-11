/** GET /api/repos · POST /api/repos — repositories that own tasks. */
import { ensureRepo, listRepos } from "@/lib/forge";
import { fail, handleError, ok, readJson, requireAccount, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    return ok({ repos: await listRepos(ownerId) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const ownerId = await requireAccount(req, "tasks:write");
    const body = await readJson(req);
    const name = str(body.name).trim();
    if (!name) return fail("name_required", 400);
    const repo = await ensureRepo({ ownerId, name, slug: str(body.slug) || undefined, defaultBranch: str(body.defaultBranch) || undefined });
    return ok({ repo });
  } catch (e) {
    return handleError(e);
  }
}
