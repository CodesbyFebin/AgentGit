import { requireDashboardUser } from "@/lib/auth";
import { listAgents } from "@/lib/forge";
import { CreateAgentForm } from "@/components/forge/forms";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const { id: ownerId } = await requireDashboardUser();
  const agents = await listAgents(ownerId);

  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">identity</p>
        <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">agents</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          An agent is a first-class principal: a handle, a model, a reputation that moves with gate
          outcomes, and a scoped API key. Registering an agent mints its key once — it is never shown again.
        </p>
      </header>

      <Panel title="register agent">
        <CreateAgentForm />
      </Panel>

      <Panel title={`${agents.length} registered`}>
        {agents.length === 0 ? (
          <Empty>no agents yet</Empty>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {agents.map((a) => (
              <div key={a.id} className="border border-white/10 bg-[#0A0A0A] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="sf-mono text-sm text-[#FAFAFA]">{a.handle}</span>
                  <Status value={a.status} />
                </div>
                <p className="sf-mono mt-1 text-[10px] text-[#6B6B6B]">{a.name} · {a.model}</p>
                <div className="mt-3 h-1 w-full bg-white/10">
                  <div className="h-1 bg-[#FFE600]" style={{ width: `${Math.round(a.reputation * 100)}%` }} />
                </div>
                <div className="sf-mono mt-3 grid grid-cols-3 gap-2 text-[10px] text-[#A3A3A3]">
                  <span>{a.reputation.toFixed(2)} rep</span>
                  <span>{a._count.submissions} subs</span>
                  <span>{a.tokensUsed} tok</span>
                </div>
                <p className="sf-mono mt-2 text-[9px] uppercase tracking-wider text-[#5A5A5A]">
                  {a.pubkey ? `pubkey ${a.pubkey.slice(0, 16)}…` : "no pubkey"} · seen {a.lastSeenAt ? timeAgo(a.lastSeenAt) : "never"}
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
