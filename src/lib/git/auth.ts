/**
 * Git transport authentication.
 *
 * Git clients cannot send cookies, so credentials arrive as HTTP Basic
 * (username ignored, password = API key) or a bearer token. Public
 * repositories are readable anonymously; writes always need a key with the
 * `repo:write` scope belonging to the repository's owner.
 */
import { db } from "@/lib/db";
import { ALL_SCOPES, parseScopes, sha256, verifyApiKey, type Scope } from "@/lib/auth";
import { atLeast, roleFor, type Role } from "@/lib/rbac";

export interface GitPrincipal {
  kind: "anonymous" | "key";
  userId: string | null;
  agentId: string | null;
  keyId: string | null;
  scopes: Scope[];
}

export const ANONYMOUS: GitPrincipal = {
  kind: "anonymous",
  userId: null,
  agentId: null,
  keyId: null,
  scopes: [],
};

function basicPassword(header: string | null): string | null {
  if (!header || !/^basic /i.test(header)) return null;
  try {
    const decoded = Buffer.from(header.slice(6).trim(), "base64").toString("utf8");
    const idx = decoded.indexOf(":");
    return idx >= 0 ? decoded.slice(idx + 1) : decoded;
  } catch {
    return null;
  }
}

/** Resolve the caller of a git request. Never throws. */
export async function gitPrincipal(req: Request): Promise<GitPrincipal> {
  const header = req.headers.get("authorization");
  const bearer = header && /^bearer /i.test(header) ? header.slice(7).trim() : null;
  const token = bearer ?? basicPassword(header);
  if (!token) return ANONYMOUS;
  const key = await verifyApiKey(token);
  if (!key) return ANONYMOUS;
  return {
    kind: "key",
    userId: key.userId,
    agentId: key.agentId,
    keyId: key.keyId,
    scopes: key.scopes,
  };
}

/** Owner handle for a user, used in clone URLs. */
export function ownerHandle(user: { email: string; name: string | null }): string {
  const base = (user.name || user.email.split("@")[0] || "owner")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base.slice(0, 39) || "owner";
}

export interface RepoAccess {
  role: Role | null;
  read: boolean;
  write: boolean;
  reason?: string;
}

/**
 * Effective access for a git caller. Reads follow visibility + membership;
 * writes require the `repo:write` scope *and* the writer role.
 */
export async function accessFor(
  repo: { id: string; visibility: string; createdById: string | null; protectedBranches: string },
  principal: GitPrincipal
): Promise<RepoAccess> {
  const role = await roleFor(repo, principal.userId);
  const read = repo.visibility === "public" || (role !== null && principal.scopes.includes("repo:read"));
  if (principal.kind !== "key") {
    return { role, read, write: false, reason: read ? undefined : "authentication_required" };
  }
  if (!principal.scopes.includes("repo:write" as Scope)) {
    return { role, read, write: false, reason: "missing_scope" };
  }
  const write = atLeast(role, "writer");
  return { role, read, write, reason: write ? undefined : "insufficient_role" };
}

/** WWW-Authenticate challenge for 401s so git prompts for credentials. */
export function challenge(realm = "AgentGit"): Record<string, string> {
  return {
    "WWW-Authenticate": `Basic realm="${realm}", charset="UTF-8"`,
    "Content-Type": "text/plain; charset=utf-8",
  };
}

export async function ownerOfRepo(createdById: string | null): Promise<string | null> {
  if (!createdById) return null;
  const user = await db.user.findUnique({ where: { id: createdById } });
  return user ? ownerHandle(user) : null;
}

export { ALL_SCOPES, parseScopes, sha256 };
