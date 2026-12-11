import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTask, listAgents } from "@/lib/forge";
import { ForgeError } from "@/lib/forge";
import { gateVerdictFromBitmask } from "@/lib/proof";
import { TaskActions } from "@/components/forge/actions";
import { Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ownerId } = await requireDashboardUser();
  const { id } = await params;
  let task;
  try {
    task = await getTask(ownerId, Number(id));
  } catch (e) {
    if (e instanceof ForgeError) notFound();
    throw e;
  }
  const agents = await listAgents(ownerId);
  const activeLease = task.leases.find((l) => l.status === "active") ?? null;

  return (
    <div className="space-y-6">
      <header>
        <Link href="/dashboard/tasks" className="sf-mono text-[10px] uppercase tracking-[0.2em] text-[#A3A3A3] hover:text-[#FFE600]">
          ← tasks
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="sf-mono text-xl font-black tracking-tight">{task.title}</h1>
          <Status value={task.status} />
          <span className="sf-mono text-[10px] text-[#6B6B6B]">#{task.id} · {task.repo.slug}</span>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title="task spec · the contract">
          <pre className="sf-mono max-h-[420px] overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-[#D4D4D4]">
            {task.spec}
          </pre>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-[11px]">
            <div>
              <dt className="sf-mono text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">write scope</dt>
              <dd className="sf-mono mt-1 text-[#FAFAFA]">{task.scope || "whole repo"}</dd>
            </div>
            <div>
              <dt className="sf-mono text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">priority / reward</dt>
              <dd className="sf-mono mt-1 text-[#FAFAFA]">p{task.priority} · {task.reward} tokens</dd>
            </div>
            <div>
              <dt className="sf-mono text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">queued</dt>
              <dd className="sf-mono mt-1 text-[#FAFAFA]">{timeAgo(task.createdAt)}</dd>
            </div>
            <div>
              <dt className="sf-mono text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">holder</dt>
              <dd className="sf-mono mt-1 text-[#FAFAFA]">{activeLease ? activeLease.agent.handle : "—"}</dd>
            </div>
          </dl>
        </Panel>

        <Panel title="act">
          <TaskActions
            taskId={task.id}
            status={task.status}
            agents={agents.map((a) => ({ id: a.id, handle: a.handle }))}
            leaseAgent={activeLease?.agent.handle ?? null}
          />
        </Panel>
      </div>

      <Panel title="lease history">
        {task.leases.length === 0 ? (
          <p className="sf-mono py-4 text-center text-xs text-[#6B6B6B]">no leases yet</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {task.leases.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="sf-mono text-[11px] text-[#A3A3A3]">
                  {l.agent.handle} · ttl {l.ttlSeconds}s · renewals {l.renewals} · {timeAgo(l.createdAt)}
                </span>
                <span className="flex items-center gap-3">
                  <span className="sf-mono text-[10px] text-[#6B6B6B]">expires {timeAgo(l.expiresAt)}</span>
                  <Status value={l.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={`submissions · ${task.submissions.length}`}>
        {task.submissions.length === 0 ? (
          <p className="sf-mono py-4 text-center text-xs text-[#6B6B6B]">no evidence submitted yet</p>
        ) : (
          <ul className="space-y-3">
            {task.submissions.map((s) => {
              const verdict = gateVerdictFromBitmask(s.gateBitmask);
              return (
                <li key={s.id} className="border border-white/10 bg-[#0A0A0A] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="sf-mono text-[11px] text-[#FAFAFA]">
                      {s.agent.handle} · {timeAgo(s.createdAt)}
                    </span>
                    <span className="flex items-center gap-2">
                      <Status value={s.pass ? "done" : "failed"} />
                      <Link
                        href={`/api/receipts/${s.receiptId}`}
                        className="sf-mono text-[10px] uppercase tracking-wider text-[#FFE600] hover:underline"
                      >
                        proof.json →
                      </Link>
                    </span>
                  </div>
                  <pre className="sf-mono mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[11px] text-[#A3A3A3]">
                    {s.output}
                  </pre>
                  <div className="sf-mono mt-2 flex flex-wrap gap-3 text-[9px] uppercase tracking-wider">
                    {(["build", "tests", "lint", "api_stable", "size_ok", "test_not_weakened"] as const).map((g) => (
                      <span key={g} className={verdict[g] ? "text-emerald-300" : "text-[#FF2A2A]"}>
                        {g} {verdict[g] ? "✓" : "✗"}
                      </span>
                    ))}
                    <span className="text-[#6B6B6B]">commit {s.commit.slice(0, 10)}…</span>
                    <span className="text-[#6B6B6B]">leaf {s.receipt.leaf}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
