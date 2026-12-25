/**
 * Git smart HTTP (protocol v0/v1) — the wire format git clients speak.
 *
 *   GET  /<owner>/<repo>.git/info/refs?service=git-upload-pack
 *   POST /<owner>/<repo>.git/git-upload-pack        (clone/fetch)
 *   POST /<owner>/<repo>.git/git-receive-pack       (push)
 *
 * The heavy lifting is done by `git upload-pack --stateless-rpc` and
 * `git receive-pack --stateless-rpc`; this module only frames pkt-lines,
 * pipes stdin/stdout and sets the headers clients expect.
 */
import { gunzipSync } from "node:zlib";
import { git } from "@/lib/git/store";

export type Service = "git-upload-pack" | "git-receive-pack";

const FLUSH = Buffer.from("0000", "ascii");

/** pkt-line: 4 hex length (including the 4 bytes) + payload. */
export function pktLine(payload: string | Buffer): Buffer {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, "utf8");
  const len = body.length + 4;
  if (len > 0xffff) throw new Error("pkt-line too long");
  return Buffer.concat([Buffer.from(len.toString(16).padStart(4, "0"), "ascii"), body]);
}

export const NO_CACHE = {
  "Cache-Control": "no-cache, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "Fri, 01 Jan 1980 00:00:00 GMT",
};

/** Advertise refs for GET /info/refs — service banner, flush, then refs. */
export async function advertiseRefs(dir: string, service: Service): Promise<Buffer> {
  const res = await git([service.replace("git-", ""), "--stateless-rpc", "--advertise-refs", dir], {
    cwd: dir,
    timeoutMs: 30_000,
  });
  if (res.code !== 0) throw new Error(res.stderr || "advertise-refs failed");
  return Buffer.concat([pktLine(`# service=${service}\n`), FLUSH, res.stdout]);
}

/** Run a stateless RPC (upload-pack / receive-pack) with a request body. */
export async function runRpc(
  dir: string,
  service: Service,
  body: Buffer,
  env: Record<string, string> = {}
): Promise<Buffer> {
  const res = await git([service.replace("git-", ""), "--stateless-rpc", dir], {
    cwd: dir,
    input: body,
    timeoutMs: 180_000,
    env,
  });
  if (res.code !== 0) throw new Error(res.stderr || `${service} failed`);
  return res.stdout;
}

const MIB = 1024 * 1024;

function envLimit(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw >= MIB ? Math.floor(raw) : fallback;
}

/** Compressed request bodies are capped before they are even decompressed. */
export const MAX_REQUEST_BYTES = envLimit("AG_GIT_MAX_BODY_BYTES", 64 * MIB);
/** A gzip bomb must not be able to expand without bound: this is the ceiling. */
export const MAX_DECOMPRESSED_BYTES = envLimit("AG_GIT_MAX_DECOMPRESSED_BYTES", 256 * MIB);

export class PayloadTooLargeError extends Error {
  readonly code = "payload_too_large";
  readonly status = 413;
  constructor(readonly limit: number) {
    super(`request body exceeds ${limit} bytes`);
    this.name = "PayloadTooLargeError";
  }
}

/** git sends gzip-compressed request bodies when the payload is large. */
export function decodeBody(raw: Buffer, encoding: string | null): Buffer {
  if (raw.length > MAX_REQUEST_BYTES) throw new PayloadTooLargeError(MAX_REQUEST_BYTES);
  if (encoding && /gzip/i.test(encoding)) {
    try {
      return gunzipSync(raw, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
    } catch (error) {
      if ((error as { code?: string })?.code === "ERR_BUFFER_TOO_LARGE") {
        throw new PayloadTooLargeError(MAX_DECOMPRESSED_BYTES);
      }
      return raw;
    }
  }
  return raw;
}

/**
 * Read a request body with a hard ceiling, whether or not the client declared
 * a Content-Length: the stream is aborted as soon as the limit is crossed, so
 * an undeclared chunked body cannot be buffered without bound.
 */
export async function readRequestBody(req: Request): Promise<Buffer> {
  if (declaredBodyTooLarge(req)) throw new PayloadTooLargeError(MAX_REQUEST_BYTES);
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REQUEST_BYTES) {
      await reader.cancel().catch(() => {});
      throw new PayloadTooLargeError(MAX_REQUEST_BYTES);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** Refuse a declared-oversized body before it is read into memory. */
export function declaredBodyTooLarge(req: Request): boolean {
  const declared = Number(req.headers.get("content-length") ?? "");
  return Number.isFinite(declared) && declared > MAX_REQUEST_BYTES;
}

/** 413 when a body was refused for size; null otherwise. */
export function tooLargeResponse(error: unknown): Response | null {
  if (error instanceof PayloadTooLargeError) {
    return new Response("request body too large\n", { status: 413 });
  }
  return null;
}

export function serviceHeaders(service: Service, kind: "advertisement" | "result"): HeadersInit {
  return {
    "Content-Type": `application/x-${service}-${kind}`,
    ...NO_CACHE,
    "X-Content-Type-Options": "nosniff",
  };
}

/** Which service a request is asking for, from ?service= or the path. */
export function parseService(raw: string | null): Service | null {
  if (raw === "git-upload-pack" || raw === "git-receive-pack") return raw;
  return null;
}
