/** POST /api/gitagentic/reset — wipe the receipt chain. */
import { NextResponse } from "next/server";
import { resetChain } from "@/lib/server-receipts";

export async function POST() {
  try {
    const { deleted } = await resetChain();
    return NextResponse.json({ ok: true, deleted });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: String(e) },
      { status: 500 }
    );
  }
}
