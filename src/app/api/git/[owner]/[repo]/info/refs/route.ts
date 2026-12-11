/** GET /<owner>/<repo>.git/info/refs?service=… — capability advertisement. */
import { assertName, repoPath } from "@/lib/git/store";
import { advertiseRefs, parseService, serviceHeaders } from "@/lib/git/protocol";
import { accessFor, challenge, gitPrincipal } from "@/lib/git/auth";
import { getGitRepo } from "@/lib/git/repos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ owner: string; repo: string }> }
) {
  const { owner, repo } = await params;
  const service = parseService(new URL(req.url).searchParams.get("service"));
  if (!service) {
    return new Response("only smart HTTP (v0/v1) is supported\n", { status: 400 });
  }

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
  const writing = service === "git-receive-pack";
  const access = await accessFor(row, principal);
  const allowed = writing ? access.write : access.read;
  if (!allowed) {
    return new Response(writing ? "write access denied\n" : "authentication required\n", {
      status: 401,
      headers: challenge(),
    });
  }

  try {
    const body = await advertiseRefs(repoPath(row.owner, row.name), service);
    return new Response(new Uint8Array(body), { headers: serviceHeaders(service, "advertisement") });
  } catch (e) {
    return new Response(`advertisement failed: ${e instanceof Error ? e.message : "error"}\n`, { status: 500 });
  }
}
