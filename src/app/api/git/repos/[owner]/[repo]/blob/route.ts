/** GET /api/git/repos/:owner/:repo/blob?path=&ref= — file contents from Git. */
import { getGitRepo } from "@/lib/git/repos";
import { readBlob } from "@/lib/git/store";
import { requireRole } from "@/lib/rbac";
import { fail, handleError, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ owner: string; repo: string }> }) {
  try {
    const principal = await requirePrincipal(req, "repo:read");
    const { owner, repo } = await params;
    const row = await getGitRepo(owner, repo);
    if (!row) return fail("repo_not_found", 404);
    const userId = principal.kind === "session" ? principal.user.id : principal.userId;
    await requireRole(row, userId, "reader");

    const url = new URL(req.url);
    const filePath = url.searchParams.get("path") ?? "";
    const ref = url.searchParams.get("ref") || row.defaultBranch;
    if (!filePath) return fail("path_required", 400);
    const raw = await readBlob(row.owner, row.name, ref, filePath);
    const isBinary = raw.includes(0);
    return ok({
      path: filePath,
      ref,
      binary: isBinary,
      size: raw.length,
      content: isBinary ? "" : raw.toString("utf8").slice(0, 200_000),
    });
  } catch (e) {
    return handleError(e);
  }
}
