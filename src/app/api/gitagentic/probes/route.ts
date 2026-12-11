/** GET /api/gitagentic/probes — server-computed XXH64 parity probes. */
import { NextResponse } from "next/server";
import { xxh64Hex } from "@/lib/gitagentic";

export const dynamic = "force-dynamic";

const PROBES = [
  "",
  "agenticgit",
  "a task is a commit; every commit is provably correct",
  "less code, more work",
];

export async function GET() {
  const probes = PROBES.map((input) => ({ input, hex: xxh64Hex(input) }));
  return NextResponse.json({ ok: true, probes });
}
