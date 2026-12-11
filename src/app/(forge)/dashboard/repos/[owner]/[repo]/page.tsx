import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMemberRepo, repoDetail } from "@/lib/git/repos";
import { GitError, logCommits, listTree } from "@/lib/git/store";
import { listReceipts } from "@/lib/git/receipts";
import { listPullRequests } from "@/lib/git/pullrequests";
import { listMembers } from "@/lib/rbac";
import { CloneField, VerifyReceiptButton } from "@/components/forge/git";
import { AddMemberForm, ProtectionForm } from "@/components/forge/pulls";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function RepoPage({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  const { id: userId } = await requireDashboardUser();
  const membership = await getMemberRepo(owner, repo, userId);
  if (!membership) notFound();
  const row = membership.repo;

  let detail: Awaited<ReturnType<typeof repoDetail>> | null = null;
  try {
    detail = await repoDetail(row);
  } catch (e) {
    if (!(e instanceof GitError)) throw e;
  }
  const commits = await logCommits(owner, repo, `refs/heads/${row.defaultBranch}`, 15).catch(() => []);
  const tree = await listTree(owner, repo, `refs/heads/${row.defaultBranch}`).catch(() => []);
  const receipts = await listReceipts(row.id, 10);
  const pulls = await listPullRequests(row.id, "open");
  const members = await listMembers(row.id);

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <Link href="/dashboard/repos" className="sf-mono text-[10px] uppercase tracking-[0.2em] text-[#A3A3A3] hover:text-[#FFE600]">
          ← repositories
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="sf-mono text-xl font-black tracking-tight">
            {row.owner}/<span className="text-[#FFE600]">{row.name}</span>
          </h1>
          <Status value={row.visibility === "public" ? "active" : "paused"} />
          <span className="sf-mono text-[10px] uppercase tracking-wider text-[#6B6B6B]">{row.visibility}</span>
        </div>
        <p className="max-w-2xl text-sm text-[#A3A3A3]">{row.description || "no description"}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link href={`/dashboard/repos/${row.owner}/${row.name}/pulls`} className="sf-mono border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-wider text-[#A3A3A3] hover:border-[#FFE600]/60 hover:text-[#FFE600]">
            pull requests · {pulls.length} open
          </Link>
          <span className="sf-mono border border-white/15 px-3 py-1.5 text-[10px] uppercase tracking-wider text-[#6B6B6B]">
            protected: {row.protectedBranches || "none"} · {row.requiredApprovals} approval{row.requiredApprovals === 1 ? "" : "s"}
          </span>
        </div>
      </header>

      <Panel title="clone">
        <div className="space-y-3">
          <CloneField url={`${process.env.AG_PUBLIC_URL ?? "http://localhost:3000"}/${row.owner}/${row.name}.git`} />
          <pre className="sf-mono overflow-x-auto border border-white/10 bg-[#0A0A0A] p-3 text-[11px] leading-relaxed text-[#A3A3A3]">
{`git clone ${process.env.AG_PUBLIC_URL ?? "http://localhost:3000"}/${row.owner}/${row.name}.git
cd ${row.name}
# private repos prompt for credentials:
#   username: anything   password: your agk_… API key`}
          </pre>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Panel title={`commits · ${row.defaultBranch}`}>
          {commits.length === 0 ? (
            <Empty>empty repository — push to create the first commit</Empty>
          ) : (
            <ul className="divide-y divide-white/5">
              {commits.map((c) => (
                <li key={c.sha} className="py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-sm text-[#FAFAFA]">{c.subject}</span>
                    <code className="sf-mono shrink-0 text-[10px] text-[#FFE600]">{c.sha.slice(0, 8)}</code>
                  </div>
                  <p className="sf-mono mt-1 text-[10px] text-[#6B6B6B]">
                    {c.author} &lt;{c.email}&gt; · {timeAgo(c.timestamp)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={`files · ${tree.length}`}>
          {tree.length === 0 ? (
            <Empty>no files yet</Empty>
          ) : (
            <ul className="space-y-1">
              {tree.slice(0, 40).map((f) => (
                <li key={f.path} className="sf-mono flex items-center justify-between gap-3 text-[11px]">
                  <Link
                    href={`/dashboard/repos/${row.owner}/${row.name}/blob/${f.path}`}
                    className="truncate text-[#D4D4D4] hover:text-[#FFE600]"
                  >
                    {f.path}
                  </Link>
                  <span className="shrink-0 text-[#6B6B6B]">{(f.size / 1024).toFixed(1)} KB</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title={`branches · ${detail?.branches.length ?? 0}`}>
        {!detail || detail.branches.length === 0 ? (
          <Empty>no branches yet</Empty>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {detail.branches.map((b) => (
              <li key={b} className="sf-mono border border-white/15 px-2 py-1 text-[10px] uppercase tracking-wider text-[#A3A3A3]">
                {b}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`members · ${members.length}`}>
          <ul className="mb-3 divide-y divide-white/5">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                <span className="sf-mono text-[11px] text-[#FAFAFA]">{m.email}</span>
                <span className="sf-mono text-[10px] uppercase tracking-wider text-[#FFE600]">{m.role}</span>
              </li>
            ))}
            {members.length === 0 && <li className="sf-mono py-2 text-[10px] text-[#6B6B6B]">owner only</li>}
          </ul>
          <AddMemberForm base={`/api/git/repos/${row.owner}/${row.name}`} roles={["reader", "writer", "maintainer", "admin"]} />
        </Panel>

        <Panel title="branch policy">
          <ProtectionForm
            base={`/api/git/repos/${row.owner}/${row.name}`}
            protectedBranches={row.protectedBranches}
            requiredApprovals={row.requiredApprovals}
          />
        </Panel>
      </div>

      <Panel title={`push receipts · ${receipts.length}`}>
        {receipts.length === 0 ? (
          <Empty>no receipts yet — push a commit</Empty>
        ) : (
          <div className="space-y-3">
            {receipts.map((r) => (
              <div key={r.id} className="border border-white/10 bg-[#0A0A0A] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sf-mono text-[11px] text-[#FAFAFA]">
                    {r.ref.replace("refs/heads/", "")} → {r.newCommit.slice(0, 10)}
                  </span>
                  <VerifyReceiptButton owner={row.owner} repo={row.name} id={r.id} />
                </div>
                <p className="sf-mono mt-1 break-all text-[10px] text-[#6B6B6B]">
                  commit_sha256 {r.commitSha256.slice(0, 32)}… · tree {r.treeHash.slice(0, 10)}… · {timeAgo(r.createdAt)}
                </p>
                <p className="sf-mono mt-1 break-all text-[10px] text-[#5A5A5A]">
                  {r.authorName} &lt;{r.authorEmail}&gt; · ed25519 {r.signature.slice(0, 24)}…
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
