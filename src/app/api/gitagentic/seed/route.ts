import { handleError, requireSession } from "@/lib/api";
/** POST /api/gitagentic/seed — seed the 4-receipt demo chain. */
import { NextResponse } from "next/server";
import { seedDemo } from "@/lib/server-receipts";

export async function POST(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    const { seeded } = await seedDemo(ownerId);
    return NextResponse.json({ ok: true, seeded });
  } catch (e) {
    return handleError(e);
  }
}
