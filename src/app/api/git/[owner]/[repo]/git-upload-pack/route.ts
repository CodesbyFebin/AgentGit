/** POST /<owner>/<repo>.git/git-upload-pack — clone / fetch (negotiation RPC). */
import { assertName, repoPath } from "@/lib/git/store";
import { decodeBody, declaredBodyTooLarge, runRpc, serviceHeaders, tooLargeResponse } from "@/lib/git/protocol";
import { accessFor, challenge, gitPrincipal } from "@/lib/git/auth";
import { getGitRepo } from "@/lib/git/repos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  if (!access.read) {
    return new Response("authentication required\n", { status: 401, headers: challenge() });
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
  try {
    const out = await runRpc(repoPath(row.owner, row.name), "git-upload-pack", body);
    return new Response(new Uint8Array(out), { headers: serviceHeaders("git-upload-pack", "result") });
  } catch (e) {
    return new Response(`upload-pack failed: ${e instanceof Error ? e.message : "error"}\n`, { status: 500 });
  }
}
