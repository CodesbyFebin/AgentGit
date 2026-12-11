/** GET /api/agents · POST /api/agents — agent identities + their API keys. */
import { createAgent, getAgent, listAgents } from "@/lib/forge";
import { db } from "@/lib/db";
import { AGENT_SCOPES, generateApiKey } from "@/lib/auth";
import { fail, handleError, ok, readJson, requireAccount, requireSession, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ownerId = await requireAccount(req, "agents:read");
    return ok({ agents: await listAgents(ownerId) });
  } catch (e) {
    return handleError(e);
  }
}

/** Create an agent and (by default) mint its scoped API key — shown once. */
export async function POST(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    const body = await readJson(req);
    const handle = str(body.handle).trim();
    if (!handle) return fail("handle_required", 400);
    const agent = await createAgent({
      handle,
      name: str(body.name) || undefined,
      model: str(body.model) || undefined,
      pubkey: str(body.pubkey) || undefined,
      ownerId,
    });

    let apiKey: string | null = null;
    if (body.issueKey !== false) {
      const { plaintext, prefix, hash } = generateApiKey();
      await db.apiKey.create({
        data: {
          name: `${agent.handle} · default`,
          prefix,
          hash,
          scopes: AGENT_SCOPES.join(","),
          agentId: agent.id,
        },
      });
      apiKey = plaintext;
    }
    return ok({ agent: await getAgent(ownerId, agent.handle), apiKey });
  } catch (e) {
    return handleError(e);
  }
}
