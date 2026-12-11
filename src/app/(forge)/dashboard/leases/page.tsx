import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { listLeases } from "@/lib/forge";
import { GcButton, LeaseActions } from "@/components/forge/actions";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function LeasesPage() {
  const { id: ownerId } = await requireDashboardUser();
  const [active, all] = await Promise.all([listLeases(ownerId, "active"), listLeases(ownerId, "all")]);
  const history = all.filter((l) => l.status !== "active").slice(0, 20);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">capability</p>
          <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">leases</h1>
          <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
            A lease is exclusive write access to a scope for a fixed TTL. Conflict is detected at claim
            time, not merge time. Expired leases are swept automatically on every read.
          </p>
        </div>
        <GcButton />
      </header>

      <Panel title={`${active.length} active`}>
        {active.length === 0 ? (
          <Empty>no active leases</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="sf-mono border-b border-white/10 text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">
                  <th className="py-2 pr-3">task</th>
                  <th className="py-2 pr-3">agent</th>
                  <th className="py-2 pr-3">scope</th>
                  <th className="py-2 pr-3">ttl</th>
                  <th className="py-2 pr-3">expires</th>
                  <th className="py-2 pr-3">actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {active.map((l) => (
                  <tr key={l.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-3 text-sm">
                      <Link href={`/dashboard/tasks/${l.taskId}`} className="text-[#FAFAFA] hover:text-[#FFE600]">
                        #{l.taskId} {l.task.title}
                      </Link>
                    </td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{l.agent.handle}</td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{l.scope || "*"}</td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{l.ttlSeconds}s</td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#FFE600]">{timeAgo(l.expiresAt)}</td>
                    <td className="py-2.5 pr-3"><LeaseActions leaseId={l.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="recent history">
        {history.length === 0 ? (
          <Empty>nothing closed yet</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {history.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="sf-mono text-[11px] text-[#A3A3A3]">
                  #{l.taskId} {l.task.title} · {l.agent.handle}
                </span>
                <span className="flex items-center gap-3">
                  <span className="sf-mono text-[10px] text-[#6B6B6B]">{timeAgo(l.createdAt)}</span>
                  <Status value={l.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
