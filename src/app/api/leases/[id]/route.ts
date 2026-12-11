/** PATCH /api/leases/:id (renew TTL) · DELETE /api/leases/:id (release). */
import { releaseLease, renewLease } from "@/lib/forge";
import { handleError, num, ok, readJson, accountId, requirePrincipal } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "leases:write");
    const ownerId = accountId(principal);
    const { id } = await params;
    const body = await readJson(req);
    const agentId = principal.kind === "key" ? principal.agentId ?? undefined : undefined;
    const lease = await renewLease({ ownerId, leaseId: id, agentId, ttlSeconds: num(body.ttlSeconds, 900) });
    return ok({ lease });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const principal = await requirePrincipal(req, "leases:write");
    const ownerId = accountId(principal);
    const { id } = await params;
    const agentId = principal.kind === "key" ? principal.agentId ?? undefined : undefined;
    return ok(await releaseLease({ ownerId, leaseId: id, agentId }));
  } catch (e) {
    return handleError(e);
  }
}
