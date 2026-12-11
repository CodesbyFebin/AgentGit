import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMemberRepo } from "@/lib/git/repos";
import { pullDetail } from "@/lib/git/pullrequests";
import { MergeControls, ReviewControls } from "@/components/forge/pulls";
import { Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function PullPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string; number: string }>;
}) {
  const { owner, repo, number } = await params;
  const { id: userId } = await requireDashboardUser();
  const membership = await getMemberRepo(owner, repo, userId);
  if (!membership) notFound();
  const row = membership.repo;

  let detail: Awaited<ReturnType<typeof pullDetail>>;
  try {
    detail = await pullDetail(row, Number(number));
  } catch {
    notFound();
  }
  const base = `/api/git/repos/${owner}/${repo}`;
  const { pr, diff, approvals, changesRequested, baseMoved, canMerge } = detail;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href={`/dashboard/repos/${owner}/${repo}/pulls`} className="sf-mono text-[10px] uppercase tracking-[0.2em] text-[#A3A3A3] hover:text-[#FFE600]">
          ← pull requests
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="sf-mono text-xl font-black tracking-tight">#{pr.number} {pr.title}</h1>
          <Status value={pr.status} />
        </div>
        <p className="sf-mono text-[11px] text-[#6B6B6B]">
          {pr.sourceBranch} → {pr.targetBranch} · head {pr.headSha.slice(0, 8)} · {diff.ahead} ahead / {diff.behind} behind · opened {timeAgo(pr.createdAt)}
        </p>
        {pr.body && <p className="max-w-3xl text-sm text-[#A3A3A3]">{pr.body}</p>}
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="border border-white/10 bg-[#0E0E0C] px-4 py-3">
          <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">approvals</div>
          <div className="sf-mono mt-1 text-xl font-black text-[#FAFAFA]">{approvals} / {row.requiredApprovals}</div>
        </div>
        <div className="border border-white/10 bg-[#0E0E0C] px-4 py-3">
          <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">files</div>
          <div className="sf-mono mt-1 text-xl font-black text-[#FAFAFA]">{diff.files.length}</div>
        </div>
        <div className="border border-white/10 bg-[#0E0E0C] px-4 py-3">
          <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">changes requested</div>
          <div className={`sf-mono mt-1 text-xl font-black ${changesRequested ? "text-[#FF2A2A]" : "text-[#FAFAFA]"}`}>
            {changesRequested ? "yes" : "no"}
          </div>
        </div>
        <div className="border border-white/10 bg-[#0E0E0C] px-4 py-3">
          <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">base moved</div>
          <div className={`sf-mono mt-1 text-xl font-black ${baseMoved ? "text-[#FFE600]" : "text-[#FAFAFA]"}`}>
            {baseMoved ? "yes" : "no"}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Panel title={`diff · ${diff.files.length} file${diff.files.length === 1 ? "" : "s"}`}>
          <ul className="mb-3 space-y-1">
            {diff.files.map((f) => (
              <li key={f.path} className="sf-mono flex items-center justify-between gap-3 text-[11px]">
                <span className="truncate text-[#D4D4D4]">{f.path}</span>
                <span className="shrink-0">
                  <span className="text-emerald-300">+{f.additions}</span> <span className="text-[#FF2A2A]">−{f.deletions}</span>
                </span>
              </li>
            ))}
          </ul>
          <pre className="sf-mono max-h-[420px] overflow-auto whitespace-pre border border-white/10 bg-[#0A0A0A] p-3 text-[10px] leading-relaxed text-[#A3A3A3]">
            {diff.patch || "no textual diff"}
          </pre>
        </Panel>

        <div className="space-y-6">
          <Panel title="review">
            {pr.status === "open" ? <ReviewControls base={base} number={pr.number} /> : <p className="sf-mono text-xs text-[#6B6B6B]">pull request is {pr.status}</p>}
            <ul className="mt-4 space-y-2 border-t border-white/10 pt-3">
              {pr.reviews.map((r) => (
                <li key={r.id} className="sf-mono text-[10px] text-[#A3A3A3]">
                  <span className={r.state === "approved" ? "text-emerald-300" : r.state === "changes_requested" ? "text-[#FF2A2A]" : "text-[#A3A3A3]"}>
                    {r.state}
                  </span>{" "}
                  · {timeAgo(r.createdAt)}
                  {r.body && <span className="block text-[#6B6B6B]">{r.body}</span>}
                </li>
              ))}
              {pr.reviews.length === 0 && <li className="sf-mono text-[10px] text-[#6B6B6B]">no reviews yet</li>}
            </ul>
          </Panel>

          <Panel title="merge">
            {pr.status === "merged" ? (
              <p className="sf-mono text-xs text-[#A3A3A3]">
                merged {timeAgo(pr.mergedAt ?? pr.updatedAt)} via {pr.mergeStrategy} · <span className="text-[#FFE600]">{pr.mergeSha?.slice(0, 12)}</span>
              </p>
            ) : (
              <MergeControls base={base} number={pr.number} canMerge={canMerge} />
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
