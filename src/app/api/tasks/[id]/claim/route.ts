/** POST /api/tasks/:id/claim — acquire a TTL lease on the task. */
import { claimTask } from "@/lib/forge";
import { resolveAgentId } from "@/lib/principal";
import { handleError, num, ok, readJson, accountId, requirePrincipal, str } from "@/lib/api";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, "leases:write");
    const ownerId = accountId(principal);
    const { id } = await params;
    const body = await readJson(req);
    const agentId = await resolveAgentId(principal, str(body.agentId));
    const result = await claimTask({
      ownerId,
      taskId: num(id, -1),
      agentId,
      ttlSeconds: num(body.ttlSeconds, 900),
    });
    return ok({ ...result });
  } catch (e) {
    return handleError(e);
  }
}
