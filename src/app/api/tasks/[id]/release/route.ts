/** POST /api/tasks/:id/release — drop the active lease, task back to open. */
import { db } from "@/lib/db";
import { releaseLease } from "@/lib/forge";
import { resolveAgentId } from "@/lib/principal";
import { fail, handleError, num, ok, readJson, accountId, requirePrincipal, str } from "@/lib/api";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const principal = await requirePrincipal(req, "leases:write");
    const ownerId = accountId(principal);
    const { id } = await params;
    const body = await readJson(req);
    const agentId = await resolveAgentId(principal, str(body.agentId));
    const lease = await db.lease.findFirst({
      where: { taskId: num(id, -1), agentId, status: "active", task: { repo: { ownerId } } },
      orderBy: { createdAt: "desc" },
    });
    if (!lease) return fail("no_active_lease", 409);
    const leaseToken = str(body.leaseToken) || req.headers.get("x-lease-token") || "";
    return ok(await releaseLease({ ownerId, leaseId: lease.id, agentId, leaseToken }));
  } catch (e) {
    return handleError(e);
  }
}
