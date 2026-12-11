/** POST /api/gitagentic/hash — server-computed XXH64 of arbitrary input. */
import { NextRequest, NextResponse } from "next/server";
import { xxh64Hex } from "@/lib/gitagentic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const input = typeof body?.input === "string" ? body.input : "";
  const seed = body?.seed ? BigInt(body.seed) : 0n;
  const hex = xxh64Hex(input, seed);
  const bytes = new TextEncoder().encode(input).length;
  return NextResponse.json({ hex, bytes, ok: true });
}
