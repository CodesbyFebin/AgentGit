/** GET /api/agents · POST /api/agents — agent identities + their API keys. */
import { createAgent, getAgent, listAgents } from "@/lib/forge";
import { db } from "@/lib/db";
import { ALL_SCOPES, generateApiKey } from "@/lib/auth";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "agents:read");
    return ok({ agents: await listAgents() });
  } catch (e) {
    return handleError(e);
  }
}

/** Create an agent and (by default) mint its scoped API key — shown once. */
export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, "tasks:write");
    const body = await readJson(req);
    const handle = str(body.handle).trim();
    if (!handle) return fail("handle_required", 400);
    const agent = await createAgent({
      handle,
      name: str(body.name) || undefined,
      model: str(body.model) || undefined,
      pubkey: str(body.pubkey) || undefined,
      ownerId: principal.kind === "session" ? principal.user.id : principal.userId,
    });

    let apiKey: string | null = null;
    if (body.issueKey !== false) {
      const { plaintext, prefix, hash } = generateApiKey();
      await db.apiKey.create({
        data: {
          name: `${agent.handle} · default`,
          prefix,
          hash,
          scopes: ALL_SCOPES.join(","),
          agentId: agent.id,
        },
      });
      apiKey = plaintext;
    }
    return ok({ agent: await getAgent(agent.handle), apiKey });
  } catch (e) {
    return handleError(e);
  }
}
