import { requireDashboardUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { parseScopes, SCOPES } from "@/lib/auth";
import { listAgents } from "@/lib/forge";
import { CreateKeyForm } from "@/components/forge/forms";
import { RevokeKeyButton } from "@/components/forge/actions";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function KeysPage() {
  const { id: ownerId } = await requireDashboardUser();
  const [keys, agents] = await Promise.all([
    db.apiKey.findMany({ where: { OR: [{ userId: ownerId }, { userId: null, agent: { ownerId } }] }, orderBy: { createdAt: "desc" }, include: { agent: true, user: true } }),
    listAgents(ownerId),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">credentials</p>
        <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">api keys</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          Keys are capability-scoped and hashed at rest — only the prefix is stored in the clear.
          Send one as <code className="sf-mono text-[#FFE600]">Authorization: Bearer agk_…</code>.
        </p>
      </header>

      <Panel title="mint a key">
        <CreateKeyForm agents={agents.map((a) => ({ id: a.id, handle: a.handle }))} />
        <p className="sf-mono mt-3 text-[10px] uppercase tracking-wider text-[#5A5A5A]">
          scopes: {SCOPES.join(" · ")}
        </p>
      </Panel>

      <Panel title={`${keys.length} key${keys.length === 1 ? "" : "s"}`}>
        {keys.length === 0 ? (
          <Empty>no keys yet</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="sf-mono text-sm text-[#FAFAFA]">{k.name}</span>
                    {k.revokedAt && <Status value="failed" />}
                  </div>
                  <p className="sf-mono mt-1 text-[10px] text-[#6B6B6B]">
                    agk_{k.prefix}_… · {k.agent ? `agent ${k.agent.handle}` : k.user?.email ?? "user"} ·{" "}
                    {parseScopes(k.scopes).length} scopes ·{" "}
                    {k.lastUsedAt ? `used ${timeAgo(k.lastUsedAt)}` : "never used"}
                  </p>
                  <p className="sf-mono mt-0.5 text-[9px] uppercase tracking-wider text-[#5A5A5A]">
                    {parseScopes(k.scopes).join(" · ")}
                  </p>
                </div>
                {!k.revokedAt && <RevokeKeyButton id={k.id} />}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
