/** Shared helpers for the REST surface: uniform envelopes + auth guards. */
import { NextResponse } from "next/server";
import { consumeRateLimit, RateLimitError } from "@/lib/rate-limit";
import { ForgeError } from "@/lib/forge";
import { authenticate, hasScope, type Principal, type Scope } from "@/lib/auth";

/** Writes allowed per principal per minute. The suites drive many writes in a
 *  few seconds, so tests raise it through AG_WRITE_RATE_LIMIT. */
export const WRITE_RATE_LIMIT = (() => {
  const raw = Number(process.env.AG_WRITE_RATE_LIMIT);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 120;
})();

/** Prisma hands back BigInt columns; JSON has no BigInt. Normalise once. */
export function jsonSafe<T>(data: T): T {
  return JSON.parse(
    JSON.stringify(data, (_key, value) => (typeof value === "bigint" ? value.toString() : value))
  ) as T;
}

export function ok(data: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: true, ...jsonSafe(data) });
}

export function fail(code: string, status = 400, detail?: unknown) {
  return NextResponse.json({ ok: false, error: code, detail: jsonSafe(detail ?? null) }, { status });
}

export function handleError(e: unknown) {
  if (e instanceof RateLimitError) {
    const response = fail("rate_limited", 429);
    response.headers.set("Retry-After", String(e.retryAfter));
    return response;
  }
  if (e instanceof ForgeError) return fail(e.code, e.status, e.detail);
  // GitError and friends carry their own status without importing the runtime
  const coded = e as { code?: unknown; status?: unknown; detail?: unknown; message?: string };
  if (typeof coded?.code === "string" && typeof coded?.status === "number") {
    return fail(coded.code, coded.status, coded.detail ?? coded.message);
  }
  console.error("[api]", e);
  return fail("internal_error", 500);
}

export async function requirePrincipal(req: Request, scope?: Scope): Promise<Principal> {
  const principal = await authenticate(req);
  if (!principal) throw new ForgeError("unauthorized", 401);
  if (scope && !hasScope(principal, scope)) throw new ForgeError("forbidden", 403, { required: scope });
  if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) {
    const id = principal.kind === "session" ? principal.user.id : principal.userId ?? principal.keyId;
    await consumeRateLimit(`write:${id}`, WRITE_RATE_LIMIT);
  }
  return principal;
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

export function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

export function bool(v: unknown, fallback = true): boolean {
  return typeof v === "boolean" ? v : fallback;
}

export function accountId(principal: Principal): string {
  const id = principal.kind === "session" ? principal.user.id : principal.userId;
  if (!id) throw new ForgeError("account_required", 403);
  return id;
}

export async function requireAccount(req: Request, scope?: Scope): Promise<string> {
  return accountId(await requirePrincipal(req, scope));
}

export async function requireSession(req: Request) {
  const principal = await requirePrincipal(req);
  if (principal.kind !== "session") throw new ForgeError("session_required", 403);
  return principal.user;
}
