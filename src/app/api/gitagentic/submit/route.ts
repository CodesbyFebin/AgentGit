import { handleError, requireSession } from "@/lib/api";
/** POST /api/gitagentic/submit — append an evidence receipt to the chain. */
import { NextRequest, NextResponse } from "next/server";
import { submitReceipt } from "@/lib/server-receipts";
import type { EvidenceSource } from "@/lib/proof";

const SOURCES: EvidenceSource[] = ["code", "web", "document", "tool"];

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const taskSpec = typeof body?.taskSpec === "string" ? body.taskSpec : "";
  const code = typeof body?.code === "string" ? body.code : "";
  const output = typeof body?.output === "string" ? body.output : "";
  const model = typeof body?.model === "string" ? body.model : undefined;
  const rawSource = typeof body?.source === "string" ? body.source : "code";
  const source: EvidenceSource = SOURCES.includes(rawSource as EvidenceSource)
    ? (rawSource as EvidenceSource)
    : "code";

  if (taskSpec.length + code.length + output.length > 100_000 || (model?.length ?? 0) > 100) {
    return NextResponse.json({ ok: false, error: "input_too_large" }, { status: 413 });
  }

  if (!taskSpec && !code) {
    return NextResponse.json(
      { ok: false, error: "taskSpec or code is required" },
      { status: 400 }
    );
  }

  try {
    const { id: ownerId } = await requireSession(req);
    const { id, leafHex } = await submitReceipt({ chainKey: `demo:${ownerId}`, taskSpec, code, output, model, source });
    return NextResponse.json({ ok: true, id, leafHex, source });
  } catch (e) {
    return handleError(e);
  }
}
