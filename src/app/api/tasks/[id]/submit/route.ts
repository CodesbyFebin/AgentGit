/** POST /api/tasks/:id/submit — run gates, append a receipt, close the lease. */
import { submitTask } from "@/lib/forge";
import { resolveAgentId } from "@/lib/principal";
import { bool, handleError, num, ok, readJson, requirePrincipal, str } from "@/lib/api";
import type { EvidenceSource } from "@/lib/proof";

const SOURCES: EvidenceSource[] = ["code", "web", "document", "tool"];

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, "receipts:write");
    const { id } = await params;
    const body = await readJson(req);
    const agentId = await resolveAgentId(principal, str(body.agentId));
    const rawGates = (body.gates ?? {}) as Record<string, unknown>;
    const source = SOURCES.includes(str(body.source) as EvidenceSource)
      ? (str(body.source) as EvidenceSource)
      : "code";
    const result = await submitTask({
      taskId: num(id, NaN),
      agentId,
      output: str(body.output),
      code: str(body.code) || undefined,
      model: str(body.model) || undefined,
      source,
      gates: {
        build: bool(rawGates.build, true),
        testsPass: bool(rawGates.testsPass, true),
        lintClean: bool(rawGates.lintClean, true),
        apiStable: bool(rawGates.apiStable, true),
        sizeOk: bool(rawGates.sizeOk, true),
        testNotWeakened: bool(rawGates.testNotWeakened, true),
      },
    });
    return ok({ ...result });
  } catch (e) {
    return handleError(e);
  }
}
