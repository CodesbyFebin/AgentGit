/** GET /api/gitagentic/chain — the full hash-chained receipt set + Merkle root. */
import { NextResponse } from "next/server";
import { getChain } from "@/lib/server-receipts";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const chain = await getChain();
    return NextResponse.json({ ok: true, ...chain });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: String(e) },
      { status: 500 }
    );
  }
}
