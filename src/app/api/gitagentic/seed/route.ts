/** POST /api/gitagentic/seed — seed the 4-receipt demo chain. */
import { NextResponse } from "next/server";
import { seedDemo } from "@/lib/server-receipts";

export async function POST() {
  try {
    const { seeded } = await seedDemo();
    return NextResponse.json({ ok: true, seeded });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: String(e) },
      { status: 500 }
    );
  }
}
