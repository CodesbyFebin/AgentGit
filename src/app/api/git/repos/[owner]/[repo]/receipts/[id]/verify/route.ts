/** POST /api/git/repos/:owner/:repo/receipts/:id/verify — re-check evidence. */
import { verifyReceipt } from "@/lib/git/receipts";
import { fail, handleError, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ owner: string; repo: string; id: string }> }) {
  try {
    await requirePrincipal(req, "repo:read");
    const { id } = await params;
    const result = await verifyReceipt(id);
    if (!result) return fail("receipt_not_found", 404);
    return ok({ verification: result });
  } catch (e) {
    return handleError(e);
  }
}
