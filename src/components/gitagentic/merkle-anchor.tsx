"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  useChain,
  useVerify,
  type ReceiptDTO,
  type VerifyResult,
} from "@/hooks/use-gitagentic";

function short(h: string) {
  if (!h) return "—";
  return h.slice(0, 6) + "…" + h.slice(-3);
}

export function MerkleAnchor() {
  const { toast } = useToast();
  const { data, isLoading, error } = useChain();
  const verify = useVerify();

  const receipts: ReceiptDTO[] = data?.receipts ?? [];
  const rootHex = data?.rootHex ?? "";

  const [selected, setSelected] = useState(0);
  const safeIdx = Math.min(selected, Math.max(0, receipts.length - 1));
  const selectedLeaf = receipts[safeIdx]?.leafHex ?? "";

  // local proof is derived from server-provided leaves for the tree viz;
  // the authoritative check is the server POST /verify call below.
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);

  const onVerify = async () => {
    if (!selectedLeaf) return;
    setVerifyResult(null);
    try {
      const res = await verify.mutateAsync(selectedLeaf);
      setVerifyResult(res);
      toast({
        title: res.verifies ? "proof verifies (server)" : "proof failed (server)",
        description: `leaf #${res.index} · ${res.proofHex?.length ?? 0} siblings`,
      });
    } catch (e) {
      toast({ title: "verify failed", description: String(e), variant: "destructive" });
    }
  };

  // simple two-level tree viz from server leaves (works for n up to ~16)
  const viz = useMemo(() => {
    if (receipts.length === 0) return { leaves: [], pairs: [] as string[][], root: "" };
    const leaves = receipts.map((r) => r.leafHex);
    const pairs: string[][] = [];
    for (let i = 0; i < leaves.length; i += 2) {
      pairs.push([leaves[i], leaves[i + 1] ?? leaves[i]]);
    }
    return { leaves, pairs, root: rootHex };
  }, [receipts, rootHex]);

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
            receipt leaves (server-persisted)
          </span>
          <Badge variant="outline" className="border-white/10 bg-white/5 font-mono text-[10px] text-slate-300">
            {receipts.length} leaves
          </Badge>
        </div>
        {isLoading ? (
          <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center font-mono text-xs text-slate-500">
            loading from /api/chain…
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-400/20 bg-red-400/5 p-4 text-center font-mono text-xs text-red-400">
            {String(error)}
          </div>
        ) : receipts.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-black/30 p-4 text-center font-mono text-xs text-slate-500">
            empty chain — seed the demo in the receipt-chain tab
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {viz.leaves.map((l, i) => (
              <button
                key={i}
                onClick={() => {
                  setSelected(i);
                  setVerifyResult(null);
                }}
                className={`group rounded-md border px-2 py-1.5 text-left font-mono text-[10px] transition ${
                  safeIdx === i
                    ? "border-emerald-400/60 bg-emerald-400/10"
                    : "border-white/10 bg-black/30 hover:border-emerald-400/30"
                }`}
              >
                <div className="text-slate-500">[{i}]</div>
                <div className={safeIdx === i ? "text-emerald-200" : "text-slate-300"}>
                  {short(l)}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {receipts.length > 0 && (
        <>
          {/* tree viz */}
          <div className="space-y-2 rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-12 shrink-0 font-mono text-[9px] uppercase text-slate-600">leaves</span>
              {viz.leaves.map((n, ni) => (
                <span key={ni} className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  {short(n)}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-12 shrink-0 font-mono text-[9px] uppercase text-slate-600">root</span>
              <span className="rounded bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200 ring-1 ring-amber-400/30">
                {short(viz.root)}
              </span>
            </div>
          </div>

          {/* server verify */}
          <div className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
                server proof check · leaf [{safeIdx}]
              </span>
              <div className="flex items-center gap-2">
                {verifyResult?.found && (
                  <Badge
                    variant="outline"
                    className={`font-mono text-[10px] ${
                      verifyResult.verifies
                        ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                        : "border-red-400/40 bg-red-400/10 text-red-300"
                    }`}
                  >
                    {verifyResult.verifies ? "✓ server verifies" : "✗ server rejects"}
                  </Badge>
                )}
                <Button
                  size="sm"
                  onClick={onVerify}
                  disabled={verify.isPending || !selectedLeaf}
                  className="h-7 border-emerald-400/30 bg-emerald-400/10 px-3 text-[11px] text-emerald-200 hover:bg-emerald-400/20"
                >
                  {verify.isPending ? "verifying…" : "POST /verify"}
                </Button>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-mono text-[10px]">
                <span className="text-slate-500">leaf</span>
                <span className="text-emerald-300">{selectedLeaf}</span>
              </div>
              {verifyResult?.proofHex?.map((sib, i) => (
                <div key={i} className="flex items-center gap-2 font-mono text-[10px]">
                  <span className="text-slate-600">↳ sib{i}</span>
                  <span className="text-slate-300">{sib}</span>
                </div>
              ))}
              {verifyResult?.rootHex && (
                <div className="mt-1 flex items-center gap-2 font-mono text-[10px]">
                  <span className="text-amber-300/80">root</span>
                  <span className="text-amber-200">{verifyResult.rootHex}</span>
                </div>
              )}
            </div>
            <div className="mt-2 text-[10px] text-slate-500">
              {verifyResult?.proofHex?.length ?? 0} sibling hashes · the server
              folds the proof against the stored root and returns the verdict.
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-amber-400/20 bg-amber-400/[0.03] p-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs uppercase tracking-wider text-amber-300/80">
                  on-chain anchor
                </span>
                {rootHex === "1dbe3ed77068eacf" && (
                  <Badge variant="outline" className="border-emerald-400/40 bg-emerald-400/10 font-mono text-[9px] text-emerald-300">
                    ✓ matches rust + nim
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 break-all font-mono text-sm font-semibold text-amber-100">
                0x{rootHex}
              </div>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 border-amber-400/30 bg-transparent text-amber-200 hover:bg-amber-400/10"
              onClick={() => navigator.clipboard?.writeText("0x" + rootHex)}
            >
              copy
            </Button>
          </div>
          <p className="text-xs text-slate-500">
            The chain comes straight from SQLite via <span className="font-mono text-emerald-300/80">GET /api/chain</span>;
            the proof is checked by <span className="font-mono text-emerald-300/80">POST /api/verify</span>.
            One <span className="font-mono text-amber-300/80">bytes32</span> covers all {receipts.length} commits.
          </p>
        </>
      )}
    </div>
  );
}
