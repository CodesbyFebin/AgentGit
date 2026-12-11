/** GET /api/git/repos/:owner/:repo/receipts — signed evidence for pushes. */
import { getMemberRepo } from "@/lib/git/repos";
import { listReceipts } from "@/lib/git/receipts";
import { fail, handleError, ok, requireAccount } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ owner: string; repo: string }> }) {
  try {
    const userId = await requireAccount(req, "repo:read");
    const { owner, repo } = await params;
    const membership = await getMemberRepo(owner, repo, userId);
    if (!membership) return fail("repo_not_found", 404);
    return ok({ receipts: await listReceipts(membership.repo.id) });
  } catch (e) {
    return handleError(e);
  }
}
