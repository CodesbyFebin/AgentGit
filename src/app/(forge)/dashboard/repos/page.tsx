import Link from "next/link";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { listGitRepos } from "@/lib/git/repos";
import { ownerHandle } from "@/lib/git/auth";
import { CreateRepoForm } from "@/components/forge/git";
import { Empty, Panel, Stat, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function ReposPage() {
  const user = await getCurrentUser();
  const repos = user ? await listGitRepos(user.id) : [];
  const receipts = await db.gitReceipt.count();
  const totalBytes = repos.reduce((sum, r) => sum + r.sizeBytes, 0);

  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">git core</p>
        <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">repositories</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          Real bare repositories on disk, served over the Git smart HTTP protocol. Clone and push
          with the stock <code className="sf-mono text-[#FFE600]">git</code> client — no custom client,
          no simulated history.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="repositories" value={repos.length} hint={user ? `owner: ${ownerHandle(user)}` : ""} />
        <Stat label="push receipts" value={receipts} hint="signed per ref update" />
        <Stat label="objects on disk" value={`${(totalBytes / 1024).toFixed(1)} KB`} />
        <Stat label="protocol" value="smart HTTP" hint="upload-pack · receive-pack" />
      </div>

      <Panel title="create repository">
        <CreateRepoForm />
      </Panel>

      <Panel title={`${repos.length} repo${repos.length === 1 ? "" : "s"}`}>
        {repos.length === 0 ? (
          <Empty>no repositories yet</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {repos.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link
                    href={`/dashboard/repos/${r.owner}/${r.name}`}
                    className="sf-mono text-sm text-[#FAFAFA] hover:text-[#FFE600]"
                  >
                    {r.owner}/{r.name}
                  </Link>
                  <p className="sf-mono mt-1 text-[10px] text-[#6B6B6B]">
                    {r.description || "no description"} · {r._count.receipts} receipts · updated {timeAgo(r.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Status value={r.visibility === "public" ? "active" : "paused"} />
                  <span className="sf-mono text-[10px] uppercase tracking-wider text-[#6B6B6B]">{r.visibility}</span>
                  <span className="sf-mono text-[10px] text-[#6B6B6B]">{r.headCommit ? r.headCommit.slice(0, 8) : "empty"}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
