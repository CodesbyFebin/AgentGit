/** POST /api/tasks/:id/submit — run gates, append a receipt, close the lease. */
import { submitTask } from "@/lib/forge";
import { resolveAgentId } from "@/lib/principal";
import { bool, fail, handleError, num, ok, readJson, accountId, requirePrincipal, str } from "@/lib/api";
import type { EvidenceSource } from "@/lib/proof";

const SOURCES: EvidenceSource[] = ["code", "web", "document", "tool"];

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, "receipts:write");
    const ownerId = accountId(principal);
    const { id } = await params;
    const body = await readJson(req);
    const agentId = await resolveAgentId(principal, str(body.agentId));
    const rawGates = (body.gates ?? {}) as Record<string, unknown>;
    const gateNames = ["build", "testsPass", "lintClean", "apiStable", "sizeOk", "testNotWeakened"];
    if (!gateNames.every((name) => typeof rawGates[name] === "boolean")) {
      return fail("gate_verdicts_required", 400, { gates: gateNames });
    }
    const source = SOURCES.includes(str(body.source) as EvidenceSource)
      ? (str(body.source) as EvidenceSource)
      : "code";
    const leaseToken = str(body.leaseToken) || req.headers.get("x-lease-token") || "";
    const result = await submitTask({
      ownerId,
      taskId: num(id, -1),
      agentId,
      leaseToken,
      gateRunId: str(body.gateRunId) || undefined,
      commit: str(body.commit) || undefined,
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
