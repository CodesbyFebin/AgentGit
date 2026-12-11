/**
 * Authentication for two kinds of principal:
 *
 *   - humans  → email + password, DB-backed sessions, httpOnly cookie
 *   - agents  → scoped API keys (`agk_<prefix>_<secret>`), hashed at rest
 *
 * Both resolve to a principal object the API routes and the dashboard share.
 */
import { cache } from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { db } from "@/lib/db";

export const SESSION_COOKIE = "ag_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

export const SCOPES = [
  "tasks:read",
  "tasks:write",
  "leases:write",
  "receipts:write",
  "agents:read",
  "repo:read",
  "repo:write",
] as const;
export type Scope = (typeof SCOPES)[number];

/** The full scope set granted to a dashboard session. */
export const ALL_SCOPES: Scope[] = [...SCOPES];
export const AGENT_SCOPES: Scope[] = ["tasks:read", "leases:write", "receipts:write"];

// ── passwords ────────────────────────────────────────────────────
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltHex, hashHex] = parts;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(password, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** HMAC over a receipt leaf — the `receipt_signature` field of proof.json. */
export function signLeaf(leafHex: string): string {
  const secret = process.env.AG_RECEIPT_SECRET;
  if (process.env.NODE_ENV === "production" && (!secret || secret === "dev-insecure-receipt-secret")) {
    throw new Error("AG_RECEIPT_SECRET must be set before issuing production receipts");
  }
  return createHmac("sha256", secret ?? "dev-insecure-receipt-secret").update(leafHex).digest("hex");
}

// ── sessions ─────────────────────────────────────────────────────
export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
}

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await db.session.create({
    data: { token: `sha256:${sha256(token)}`, userId, expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return token;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { token: `sha256:${sha256(token)}` } });
  jar.delete(SESSION_COOKIE);
}

/** Resolve the signed-in human, or null. Safe in server components. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { token: `sha256:${sha256(token)}` },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await db.session.deleteMany({ where: { id: session.id } });
    return null;
  }
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: session.user.role,
  };
});

export async function requireDashboardUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

// ── API keys ─────────────────────────────────────────────────────
export function generateApiKey(): { plaintext: string; prefix: string; hash: string } {
  const prefix = randomBytes(6).toString("hex");
  const secret = randomBytes(24).toString("hex");
  return {
    plaintext: `agk_${prefix}_${secret}`,
    prefix,
    hash: sha256(secret),
  };
}

export function parseScopes(raw: string): Scope[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
}

export interface ApiPrincipal {
  kind: "key";
  keyId: string;
  scopes: Scope[];
  agentId: string | null;
  userId: string | null;
}

export interface SessionPrincipal {
  kind: "session";
  user: SessionUser;
  scopes: Scope[];
}

export type Principal = ApiPrincipal | SessionPrincipal;

/** Verify an `agk_…` bearer token. Returns null when invalid/revoked. */
export async function verifyApiKey(token: string): Promise<ApiPrincipal | null> {
  const m = /^agk_([0-9a-f]{12})_([0-9a-f]{48})$/.exec(token.trim());
  if (!m) return null;
  const [, prefix, secret] = m;
  const key = await db.apiKey.findUnique({ where: { prefix }, include: { agent: { select: { ownerId: true } } } });
  if (!key || key.revokedAt) return null;
  if (key.agentId && key.userId && key.agent?.ownerId !== key.userId) return null;
  const expected = Buffer.from(key.hash, "hex");
  const actual = Buffer.from(sha256(secret), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  return {
    kind: "key",
    keyId: key.id,
    scopes: parseScopes(key.scopes),
    agentId: key.agentId,
    userId: key.userId ?? key.agent?.ownerId ?? null,
  };
}

/** Resolve any principal from a request: bearer key first, then session. */
export async function authenticate(req: Request): Promise<Principal | null> {
  const header = req.headers.get("authorization") ?? "";
  if (header.toLowerCase().startsWith("bearer ")) {
    return verifyApiKey(header.slice(7));
  }
  const user = await getCurrentUser();
  if (user) return { kind: "session", user, scopes: ALL_SCOPES };
  return null;
}

export function hasScope(p: Principal, scope: Scope): boolean {
  return p.kind === "session" || p.scopes.includes(scope);
}

/** Agent id behind a principal: API keys bound to an agent, or `?agent=` for
 *  a dashboard session (which can act on behalf of its own agents). */
export function principalAgentId(p: Principal): string | null {
  return p.kind === "key" ? p.agentId : null;
}
