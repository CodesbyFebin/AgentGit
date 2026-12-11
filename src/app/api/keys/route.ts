/** GET /api/keys · POST /api/keys — scoped credentials, hashed at rest. */
import { db } from "@/lib/db";
import { ALL_SCOPES, generateApiKey, parseScopes, SCOPES } from "@/lib/auth";
import { fail, handleError, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    const keys = await db.apiKey.findMany({
      orderBy: { createdAt: "desc" },
      include: { agent: { select: { handle: true } }, user: { select: { email: true } } },
    });
    return ok({
      keys: keys.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        scopes: parseScopes(k.scopes),
        agent: k.agent?.handle ?? null,
        user: k.user?.email ?? null,
        createdAt: k.createdAt,
        lastUsedAt: k.lastUsedAt,
        revokedAt: k.revokedAt,
      })),
      availableScopes: SCOPES,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, "tasks:write");
    const body = await readJson(req);
    const name = str(body.name).trim() || "api key";
    const agentId = str(body.agentId) || null;
    if (agentId) {
      const agent = await db.agent.findUnique({ where: { id: agentId } });
      if (!agent) return fail("agent_not_found", 404);
    }
    const requested = Array.isArray(body.scopes)
      ? (body.scopes as unknown[]).filter((s): s is string => typeof s === "string")
      : [];
    const scopes = requested.length
      ? requested.filter((s) => (SCOPES as readonly string[]).includes(s))
      : ALL_SCOPES;
    if (scopes.length === 0) return fail("no_valid_scopes", 400, { available: SCOPES });

    const { plaintext, prefix, hash } = generateApiKey();
    const key = await db.apiKey.create({
      data: {
        name,
        prefix,
        hash,
        scopes: scopes.join(","),
        agentId,
        userId: principal.kind === "session" ? principal.user.id : principal.userId,
      },
    });
    return ok({ apiKey: plaintext, key: { id: key.id, name: key.name, prefix, scopes } });
  } catch (e) {
    return handleError(e);
  }
}
