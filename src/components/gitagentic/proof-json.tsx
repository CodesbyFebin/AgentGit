"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { useChain, useProof } from "@/hooks/use-gitagentic";
import { SOURCE_META, type ProofJSON } from "@/lib/proof";

function short(h: string) {
  if (!h) return "—";
  return h.slice(0, 8) + "…" + h.slice(-4);
}

const ANCHOR_LABEL: Record<string, string> = {
  rekor: "Rekor (Sigstore transparency log)",
  opentimestamps: "OpenTimestamps (Bitcoin anchor)",
  tee: "TEE attestation (hardware)",
};

export function ProofJson() {
  const { toast } = useToast();
  const { data, isLoading } = useChain();
  const proof = useProof();

  const receipts = data?.receipts ?? [];
  const [selected, setSelected] = useState(0);
  const safeIdx = Math.min(selected, Math.max(0, receipts.length - 1));
  const leaf = receipts[safeIdx]?.leafHex ?? "";

  const [result, setResult] = useState<{ proof?: ProofJSON; verified?: boolean } | null>(null);

  const onFetch = async () => {
    if (!leaf) return;
    setResult(null);
    try {
      const res = await proof.mutateAsync(leaf);
      setResult({ proof: res.proof, verified: res.verified });
      toast({
        title: res.verified ? "proof.json built (server)" : "proof failed",
        description: res.proof ? `source: ${res.proof.source}` : "leaf not found",
      });
    } catch (e) {
      toast({ title: "proof fetch failed", description: String(e), variant: "destructive" });
    }
  };

  const json = useMemo(() => {
    if (!result?.proof) return "";
    return JSON.stringify(result.proof, null, 2);
  }, [result]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-white/10 bg-black/30 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
            pick a receipt → fetch its proof.json
          </span>
          <Button
            size="sm"
            onClick={onFetch}
            disabled={proof.isPending || !leaf}
            className="h-7 border-emerald-400/30 bg-emerald-400/10 px-3 text-[11px] text-emerald-200 hover:bg-emerald-400/20"
          >
            {proof.isPending ? "building…" : "POST /api/proof"}
          </Button>
        </div>
        {isLoading ? (
          <div className="py-4 text-center font-mono text-xs text-slate-500">loading chain…</div>
        ) : receipts.length === 0 ? (
          <div className="py-4 text-center font-mono text-xs text-slate-500">
            empty chain — seed the demo in the receipt-chain tab
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {receipts.map((r, i) => {
              const sm = SOURCE_META[r.source];
              return (
                <button
                  key={r.id}
                  onClick={() => {
                    setSelected(i);
                    setResult(null);
                  }}
                  className={`rounded border px-2 py-1 text-left font-mono text-[10px] transition ${
                    safeIdx === i
                      ? "border-emerald-400/60 bg-emerald-400/10"
                      : "border-white/10 bg-black/40 hover:border-emerald-400/30"
                  }`}
                >
                  <div className={`text-[9px] uppercase ${sm.className.split(" ")[0]}`}>{r.source}</div>
                  <div className={safeIdx === i ? "text-emerald-200" : "text-slate-300"}>
                    {short(r.leafHex)}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {result?.proof && (
        <>
          {/* canonical object */}
          <div className="overflow-hidden rounded-lg border border-white/10 bg-black/40">
            <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.02] px-3 py-2">
              <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
                proof.json · {result.proof.schema}
              </span>
              <Badge
                variant="outline"
                className={`font-mono text-[9px] ${SOURCE_META[result.proof.source].className}`}
              >
                source: {result.proof.source}
              </Badge>
            </div>
            <ScrollArea className="max-h-80">
              <pre className="m-0 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                <code>{json}</code>
              </pre>
            </ScrollArea>
          </div>

          {/* anchoring tiers */}
          <div className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="mb-2 font-mono text-xs uppercase tracking-wider text-amber-300/80">
              anchoring (offline-first, tiered)
            </div>
            <div className="space-y-2">
              <AnchorRow
                name="local"
                detail={result.proof.anchoring.local.note}
                root={result.proof.anchoring.local.root}
                ok={result.proof.anchoring.local.verified}
              />
              {(["rekor", "opentimestamps", "tee"] as const).map((k) => (
                <AnchorRow
                  key={k}
                  name={k}
                  detail={ANCHOR_LABEL[k]}
                  status={result.proof!.anchoring.external[k].status}
                />
              ))}
            </div>
            <p className="mt-2 text-[10px] text-slate-500">
              The local root is always on (git notes + Merkle, no network). External anchors are
              optional — opt in for stronger, cross-org guarantees.
            </p>
          </div>

          {/* gate verdict */}
          <div className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
                gate verdict
              </span>
              <Badge
                variant="outline"
                className={`font-mono text-[10px] ${
                  result.proof.gate_verdict.pass
                    ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
                    : "border-red-400/40 bg-red-400/10 text-red-300"
                }`}
              >
                {result.proof.gate_verdict.pass ? "PASS" : "FAIL"}
              </Badge>
            </div>
            <div className="grid grid-cols-3 gap-1 text-[10px] font-mono sm:grid-cols-6">
              {[
                ["build", result.proof.gate_verdict.build],
                ["tests", result.proof.gate_verdict.tests],
                ["lint", result.proof.gate_verdict.lint],
                ["api", result.proof.gate_verdict.api_stable],
                ["size", result.proof.gate_verdict.size_ok],
                ["no-weaken", result.proof.gate_verdict.test_not_weakened],
              ].map(([label, ok]) => (
                <div
                  key={label as string}
                  className={`rounded p-1 text-center ${
                    ok ? "bg-emerald-400/5 text-emerald-300" : "bg-red-400/5 text-red-300"
                  }`}
                >
                  {label} {ok ? "✓" : "✗"}
                </div>
              ))}
            </div>
          </div>

          <p className="text-xs text-slate-500">
            This object is what gets written into OctoBase — the shared CRDT memory. Multi-agent
            swarms read the same history; writes coordinate via AgenticGit leases.{" "}
            <span className="text-slate-400">The history itself is the evidence.</span>
          </p>
        </>
      )}
    </div>
  );
}

function AnchorRow({
  name,
  detail,
  root,
  ok,
  status,
}: {
  name: string;
  detail: string;
  root?: string;
  ok?: boolean;
  status?: string;
}) {
  const isLocal = name === "local";
  const live = isLocal ? ok : status === "anchored";
  const optional = !isLocal && status === "optional";
  return (
    <div className="flex items-center gap-3 rounded bg-black/40 px-2 py-1.5">
      <span className="w-28 shrink-0 font-mono text-[10px] uppercase text-slate-400">{name}</span>
      <span className="flex-1 truncate font-mono text-[10px] text-slate-500">{detail}</span>
      {root && <span className="hidden font-mono text-[10px] text-amber-300 sm:block">{short(root)}</span>}
      <Badge
        variant="outline"
        className={`shrink-0 font-mono text-[9px] ${
          live
            ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
            : optional
            ? "border-white/15 bg-white/5 text-slate-500"
            : "border-amber-400/40 bg-amber-400/10 text-amber-300"
        }`}
      >
        {live ? "anchored" : optional ? "optional" : "pending"}
      </Badge>
    </div>
  );
}
