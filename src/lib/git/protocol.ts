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

/** git sends gzip-compressed request bodies when the payload is large. */
export function decodeBody(raw: Buffer, encoding: string | null): Buffer {
  if (encoding && /gzip/i.test(encoding)) {
    try {
      return gunzipSync(raw);
    } catch {
      return raw;
    }
  }
  return raw;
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
