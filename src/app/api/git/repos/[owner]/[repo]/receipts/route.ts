/** GET /api/git/repos/:owner/:repo/receipts — signed evidence for pushes. */
import { getGitRepo } from "@/lib/git/repos";
import { listReceipts } from "@/lib/git/receipts";
import { fail, handleError, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ owner: string; repo: string }> }) {
  try {
    await requirePrincipal(req, "repo:read");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    return ok({ receipts: await listReceipts(row.id) });
  } catch (e) {
    return handleError(e);
  }
}
