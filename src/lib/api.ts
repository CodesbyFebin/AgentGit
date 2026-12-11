/** Shared helpers for the REST surface: uniform envelopes + auth guards. */
import { NextResponse } from "next/server";
import { ForgeError } from "@/lib/forge";
import { authenticate, hasScope, type Principal, type Scope } from "@/lib/auth";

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
  if (e instanceof ForgeError) return fail(e.code, e.status, e.detail);
  // GitError and friends carry their own status without importing the runtime
  const coded = e as { code?: unknown; status?: unknown; detail?: unknown; message?: string };
  if (typeof coded?.code === "string" && typeof coded?.status === "number") {
    return fail(coded.code, coded.status, coded.detail ?? coded.message);
  }
  console.error("[api]", e);
  return fail("internal_error", 500, e instanceof Error ? e.message : String(e));
}

export async function requirePrincipal(req: Request, scope?: Scope): Promise<Principal> {
  const principal = await authenticate(req);
  if (!principal) throw new ForgeError("unauthorized", 401);
  if (scope && !hasScope(principal, scope)) throw new ForgeError("forbidden", 403, { required: scope });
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
