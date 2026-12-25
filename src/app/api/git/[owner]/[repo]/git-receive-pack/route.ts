/**
 * POST /<owner>/<repo>.git/git-receive-pack — push.
 *
 * The push itself is executed by `git receive-pack`. Before and after the RPC
 * we snapshot refs, so every accepted ref update produces a signed
 * agentgit.receipt.v1 bound to the new commit.
 */
import { assertName, listRefs, repoPath } from "@/lib/git/store";
import { decodeBody, declaredBodyTooLarge, runRpc, serviceHeaders, tooLargeResponse } from "@/lib/git/protocol";
import { accessFor, challenge, gitPrincipal } from "@/lib/git/auth";
import { getGitRepo, syncMeta } from "@/lib/git/repos";
import { recordPushReceipts } from "@/lib/git/receipts";
import { consumeRateLimit, RateLimitError } from "@/lib/rate-limit";
import { record } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function refMap(owner: string, name: string): Promise<Map<string, string>> {
  const refs = await listRefs(owner, name).catch(() => []);
  return new Map(refs.map((r) => [r.ref, r.sha] as [string, string]));
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  let cleanOwner: string;
  let cleanRepo: string;
  try {
    cleanOwner = assertName(owner, "owner");
    cleanRepo = assertName(repo, "repo");
  } catch {
    return new Response("repository not found\n", { status: 404 });
  }

  const row = await getGitRepo(cleanOwner, cleanRepo);
  if (!row) return new Response("repository not found\n", { status: 404 });

  const principal = await gitPrincipal(req);
  const access = await accessFor(row, principal);
  if (!access.write) {
    return new Response("write access denied\n", { status: 401, headers: challenge() });
  }

  try {
    await consumeRateLimit(`write:${principal.userId ?? principal.keyId}`, 120);
  } catch (error) {
    if (!(error instanceof RateLimitError)) throw error;
    return new Response("rate limited\n", {
      status: 429, headers: { "Retry-After": String(error.retryAfter) },
    });
  }

  if (declaredBodyTooLarge(req)) return new Response("request body too large\n", { status: 413 });
  let body: Buffer;
  try {
    body = decodeBody(Buffer.from(await req.arrayBuffer()), req.headers.get("content-encoding"));
  } catch (e) {
    const tooLarge = tooLargeResponse(e);
    if (tooLarge) return tooLarge;
    throw e;
  }
  const before = await refMap(row.owner, row.name);

  let out: Buffer;
  try {
    out = await runRpc(repoPath(row.owner, row.name), "git-receive-pack", body, {
      AG_ACTOR_ROLE: access.role ?? "anonymous",
      AG_PROTECTED_BRANCHES: row.protectedBranches,
      AG_ACTOR: principal.agentId ?? principal.userId ?? "anonymous",
    });
  } catch (e) {
    return new Response(`receive-pack failed: ${e instanceof Error ? e.message : "error"}\n`, { status: 500 });
  }

  // Evidence is written after the refs move; failures here must not fail the push.
  try {
    const after = await refMap(row.owner, row.name);
    await recordPushReceipts({
      repoId: row.id,
      owner: row.owner,
      name: row.name,
      before,
      after,
    });
    await syncMeta(row.id);
    const changed = [...after.entries()].filter(([ref, sha]) => before.get(ref) !== sha);
    await record({
      actorType: principal.agentId ? "agent" : principal.userId ? "user" : "anonymous",
      actorId: principal.agentId ?? principal.userId,
      action: "git.push",
      target: `${row.owner}/${row.name}`,
      meta: { role: access.role, refs: changed.map(([ref, sha]) => ({ ref, sha })) },
    });
  } catch (e) {
    console.error("[git] receipt generation failed", e);
  }

  return new Response(new Uint8Array(out), { headers: serviceHeaders("git-receive-pack", "result") });
}
