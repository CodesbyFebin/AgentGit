import { handleError, requireSession } from "@/lib/api";
/** POST /api/gitagentic/reset — wipe the receipt chain. */
import { NextResponse } from "next/server";
import { resetDemo } from "@/lib/server-receipts";

export async function POST(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    const { deleted } = await resetDemo(ownerId);
    return NextResponse.json({ ok: true, deleted });
  } catch (e) {
    return handleError(e);
  }
}
