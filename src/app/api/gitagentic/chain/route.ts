import { handleError, requireSession } from "@/lib/api";
/** GET /api/gitagentic/chain — the full hash-chained receipt set + Merkle root. */
import { NextResponse } from "next/server";
import { getChain } from "@/lib/server-receipts";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    const chain = await getChain(`demo:${ownerId}`);
    return NextResponse.json({ ok: true, ...chain });
  } catch (e) {
    return handleError(e);
  }
}
