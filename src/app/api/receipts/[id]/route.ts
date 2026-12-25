/** GET /api/receipts/:id — proof.json for one receipt (id or leaf hex). */
import { db } from "@/lib/db";
import { getProof, verifyReceiptV2 } from "@/lib/server-receipts";
import { fail, handleError, ok, requireAccount } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    const { id } = await params;
    let leaf = /^[0-9a-f]{16}$/.test(id) ? id : null;
    if (!leaf) {
      const row = await db.receipt.findUnique({ where: { id: Number(id) || -1, chainKey: ownerId } });
      if (!row) return fail("receipt_not_found", 404);
      leaf = row.leaf;
    }
    const result = await getProof(ownerId, leaf);
    if (!result.ok || !result.proof) return fail("receipt_not_found", 404);
    const row = await db.receipt.findFirst({ where: { leaf, chainKey: ownerId } });
    const v2 = row ? await verifyReceiptV2(row) : null;
    return ok({ proof: result.proof, verified: result.verified, signature: row?.signature ?? null, v2 });
  } catch (e) {
    return handleError(e);
  }
}
