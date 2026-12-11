import { requireDashboardUser } from "@/lib/auth";
import { recentAudit } from "@/lib/audit";
import { Empty, Panel, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const { id: ownerId } = await requireDashboardUser();
  const events = await recentAudit(ownerId, 200);
  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">governance</p>
        <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">audit trail</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          Append-only record of pushes, merges, policy changes and membership edits.
        </p>
      </header>
      <Panel title={`${events.length} events`}>
        {events.length === 0 ? (
          <Empty>no events recorded yet</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="sf-mono text-[11px] text-[#FAFAFA]">
                  <span className="text-[#FFE600]">{e.action}</span> {e.target ?? ""}
                </span>
                <span className="sf-mono text-[10px] text-[#6B6B6B]">
                  {e.actorType} {e.actorId?.slice(0, 8) ?? "—"} · {timeAgo(e.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
