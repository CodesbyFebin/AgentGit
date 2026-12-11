import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMemberRepo } from "@/lib/git/repos";
import { listPullRequests } from "@/lib/git/pullrequests";
import { listRefs } from "@/lib/git/store";
import { OpenPullForm } from "@/components/forge/pulls";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function PullsPage({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  const { id: userId } = await requireDashboardUser();
  const membership = await getMemberRepo(owner, repo, userId);
  if (!membership) notFound();
  const row = membership.repo;

  const pulls = await listPullRequests(row.id);
  const branches = (await listRefs(owner, repo))
    .filter((r) => r.ref.startsWith("refs/heads/"))
    .map((r) => r.ref.replace("refs/heads/", ""));

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href={`/dashboard/repos/${owner}/${repo}`} className="sf-mono text-[10px] uppercase tracking-[0.2em] text-[#A3A3A3] hover:text-[#FFE600]">
          ← {owner}/{repo}
        </Link>
        <h1 className="sf-mono text-xl font-black tracking-tight">pull requests</h1>
        <p className="text-sm text-[#A3A3A3]">
          Proposals to move one branch onto another. Merging writes a real commit to the target ref and
          anchors a receipt; protected branches refuse direct pushes, so this is the only way in.
        </p>
      </header>

      <Panel title="open a pull request">
        <OpenPullForm branches={branches} defaultBranch={row.defaultBranch} />
      </Panel>

      <Panel title={`${pulls.length} pull request${pulls.length === 1 ? "" : "s"}`}>
        {pulls.length === 0 ? (
          <Empty>no pull requests yet</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {pulls.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link
                    href={`/dashboard/repos/${owner}/${repo}/pulls/${p.number}`}
                    className="text-sm text-[#FAFAFA] hover:text-[#FFE600]"
                  >
                    #{p.number} {p.title}
                  </Link>
                  <p className="sf-mono mt-1 text-[10px] text-[#6B6B6B]">
                    {p.sourceBranch} → {p.targetBranch} · {p._count.reviews} reviews · {timeAgo(p.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Status value={p.status} />
                  <span className="sf-mono text-[10px] uppercase tracking-wider text-[#6B6B6B]">{p.status}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
