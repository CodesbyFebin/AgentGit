/** Resolve which agent a request acts as: keys are bound, sessions choose. */
import { db } from "@/lib/db";
import { ForgeError } from "@/lib/forge";
import type { Principal } from "@/lib/auth";

export async function resolveAgentId(principal: Principal, requested?: string): Promise<string> {
  if (principal.kind === "key") {
    if (!principal.agentId) throw new ForgeError("key_not_bound_to_agent", 403);
    return principal.agentId;
  }
  const raw = (requested ?? "").trim();
  if (!raw) throw new ForgeError("agent_required", 400);
  const agent = await db.agent.findFirst({ where: { ownerId: principal.user.id, OR: [{ id: raw }, { handle: raw }] } });
  if (!agent) throw new ForgeError("agent_not_found", 404);
  return agent.id;
}
