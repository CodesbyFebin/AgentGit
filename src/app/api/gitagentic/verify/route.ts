import { handleError, requireSession } from "@/lib/api";
/** POST /api/gitagentic/verify — verify a leaf against the current root. */
import { NextRequest, NextResponse } from "next/server";
import { verifyLeaf } from "@/lib/server-receipts";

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
    const result = await verifyLeaf(`demo:${ownerId}`, leafHex);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return handleError(e);
  }
}
