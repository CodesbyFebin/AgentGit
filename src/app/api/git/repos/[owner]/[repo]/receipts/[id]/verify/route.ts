/** POST /api/git/repos/:owner/:repo/receipts/:id/verify — re-check evidence. */
import { getMemberRepo } from "@/lib/git/repos";
import { verifyReceipt } from "@/lib/git/receipts";
import { fail, handleError, ok, requireAccount } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string; id: string }> }) {
  try {
    const userId = await requireAccount(req, "repo:read");
    const { owner, repo, id } = await params;
    const membership = await getMemberRepo(owner, repo, userId);
    if (!membership) return fail("repo_not_found", 404);
    const result = await verifyReceipt(membership.repo.id, id);
    if (!result) return fail("receipt_not_found", 404);
    return ok({ verification: result });
  } catch (e) {
    return handleError(e);
  }
}
