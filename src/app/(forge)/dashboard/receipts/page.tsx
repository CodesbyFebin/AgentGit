import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { getChain } from "@/lib/server-receipts";
import { VerifyButton } from "@/components/forge/actions";
import { Empty, Panel, Stat, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage() {
  const { id: ownerId } = await requireDashboardUser();
  const chain = await getChain(ownerId);

  return (
    <div className="space-y-6">
      <header>
        <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">evidence</p>
        <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">receipts</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#A3A3A3]">
          One hash chain, ordered by id. Each leaf is XXH64 over the canonical receipt encoding and
          commits to the previous leaf. The Merkle root folds the batch into a single anchor.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="receipts" value={chain.count} />
        <Stat label="chain" value={chain.consistent ? "ok" : "broken"} />
        <Stat label="root" value={<span className="text-sm">{chain.rootHex}</span>} hint="merkle batch anchor" />
        <Stat label="verify cost" value="~5µs" hint="no re-execution" />
      </div>

      <Panel
        title="chain · oldest first"
        right={<Status value={chain.consistent ? "done" : "failed"} />}
      >
        {chain.receipts.length === 0 ? (
          <Empty>no receipts — submit a task to create one</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {chain.receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="sf-mono text-[11px] text-[#6B6B6B]">#{r.id}</span>
                    <span className="sf-mono text-[9px] uppercase tracking-wider text-[#A3A3A3]">{r.source}</span>
                    <Link href={`/api/receipts/${r.id}`} className="sf-mono text-[11px] text-[#FFE600] hover:underline">
                      {r.leafHex}
                    </Link>
                  </div>
                  <p className="sf-mono mt-0.5 text-[9px] text-[#5A5A5A]">
                    prev {r.prevLeafHex} · {timeAgo(Number(r.timestamp))}
                  </p>
                </div>
                <VerifyButton leafHex={r.leafHex} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
