/** GET /api/agents/:handle · PATCH /api/agents/:handle (status, model). */
import { db } from "@/lib/db";
import { getAgent } from "@/lib/forge";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ handle: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    await requirePrincipal(req, "agents:read");
    const { handle } = await params;
    const agent = await getAgent(handle);
    if (!agent) return fail("agent_not_found", 404);
    return ok({ agent });
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    await requirePrincipal(req, "tasks:write");
    const { handle } = await params;
    const body = await readJson(req);
    const existing = await db.agent.findUnique({ where: { handle } });
    if (!existing) return fail("agent_not_found", 404);
    const status = str(body.status);
    if (status && !["active", "paused", "retired"].includes(status)) return fail("invalid_status", 400);
    const agent = await db.agent.update({
      where: { id: existing.id },
      data: {
        status: status || undefined,
        model: str(body.model) || undefined,
        name: str(body.name) || undefined,
        pubkey: str(body.pubkey) || undefined,
      },
    });
    return ok({ agent });
  } catch (e) {
    return handleError(e);
  }
}
