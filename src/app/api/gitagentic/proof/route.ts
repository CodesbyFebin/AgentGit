import { handleError, requireSession } from "@/lib/api";
/** POST /api/gitagentic/proof — build the canonical proof.json for a receipt. */
import { NextRequest, NextResponse } from "next/server";
import { getProof } from "@/lib/server-receipts";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const leafHex = typeof body?.leafHex === "string" ? body.leafHex.trim() : "";
  if (!leafHex) {
    return NextResponse.json(
      { ok: false, error: "leafHex is required" },
      { status: 400 }
    );
  }
  try {
    const { id: ownerId } = await requireSession(req);
    const result = await getProof(`demo:${ownerId}`, leafHex);
    return NextResponse.json({ ...result, ok: true });
  } catch (e) {
    return handleError(e);
  }
}
