import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { getStats, listAgents, listLeases, listTasks } from "@/lib/forge";
import { getChain } from "@/lib/server-receipts";
import { Empty, Panel, Stat, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const { id: ownerId } = await requireDashboardUser();
  const [stats, chain, tasks, leases, agents] = await Promise.all([
    getStats(ownerId),
    getChain(ownerId),
    listTasks(ownerId, { limit: 6 }),
    listLeases(ownerId, "active"),
    listAgents(ownerId),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">live forge</p>
        <h1 className="sf-mono mt-2 text-2xl font-black tracking-tight">task = commit = proof</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          Every task becomes a lease, every lease ends in a gated commit, and every commit appends a
          receipt to one hash chain. Verification never re-runs the work.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="open tasks" value={stats.open} hint={`${stats.claimed} claimed`} />
        <Stat label="active leases" value={stats.activeLeases} hint="TTL auto-GC" />
        <Stat label="agents" value={stats.agents} hint={`${stats.submissions} submissions`} />
        <Stat label="receipts" value={stats.receipts} hint={chain.consistent ? "chain consistent" : "chain BROKEN"} />
      </div>

      <Panel
        title="merkle root · batch anchor"
        right={<Status value={chain.consistent ? "done" : "failed"} />}
      >
        <div className="flex flex-wrap items-center gap-3">
          <code className="sf-mono break-all border border-[#FFE600]/30 bg-[#FFE600]/5 px-3 py-2 text-sm text-[#FFE600]">
            {chain.rootHex}
          </code>
          <span className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">
            {chain.count} receipts · recomputed on every read
          </span>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="task queue"
          right={
            <Link href="/dashboard/tasks" className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3] hover:text-[#FFE600]">
              all →
            </Link>
          }
        >
          {tasks.length === 0 ? (
            <Empty>no tasks yet — queue one from the tasks page</Empty>
          ) : (
            <ul className="divide-y divide-white/5">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/dashboard/tasks/${t.id}`} className="block truncate text-sm text-[#FAFAFA] hover:text-[#FFE600]">
                      {t.title}
                    </Link>
                    <span className="sf-mono text-[10px] text-[#6B6B6B]">
                      {t.repo.slug} · p{t.priority} · {t.agent?.handle ?? "unclaimed"} · {timeAgo(t.createdAt)}
                    </span>
                  </div>
                  <Status value={t.status} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="active leases"
          right={
            <Link href="/dashboard/leases" className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3] hover:text-[#FFE600]">
              all →
            </Link>
          }
        >
          {leases.length === 0 ? (
            <Empty>no active leases</Empty>
          ) : (
            <ul className="divide-y divide-white/5">
              {leases.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/dashboard/tasks/${l.taskId}`} className="block truncate text-sm text-[#FAFAFA] hover:text-[#FFE600]">
                      {l.task.title}
                    </Link>
                    <span className="sf-mono text-[10px] text-[#6B6B6B]">
                      {l.agent.handle} · scope {l.scope || "*"} · expires {timeAgo(l.expiresAt)}
                    </span>
                  </div>
                  <Status value="active" />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="agent reputation">
        {agents.length === 0 ? (
          <Empty>no agents registered</Empty>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {agents.map((a) => (
              <div key={a.id} className="border border-white/10 bg-[#0A0A0A] p-3">
                <div className="flex items-center justify-between">
                  <span className="sf-mono text-xs text-[#FAFAFA]">{a.handle}</span>
                  <Status value={a.status} />
                </div>
                <div className="mt-2 h-1 w-full bg-white/10">
                  <div className="h-1 bg-[#FFE600]" style={{ width: `${Math.round(a.reputation * 100)}%` }} />
                </div>
                <p className="sf-mono mt-2 text-[10px] text-[#6B6B6B]">
                  rep {a.reputation.toFixed(2)} · {a.model} · {a._count.submissions} submissions
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
