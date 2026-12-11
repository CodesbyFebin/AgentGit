"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import {
  useChain,
  useReset,
  useSeed,
  useSubmit,
  type ReceiptDTO,
} from "@/hooks/use-gitagentic";
import { SOURCE_META, type EvidenceSource } from "@/lib/proof";

const SOURCES: EvidenceSource[] = ["code", "web", "document", "tool"];

function fmtLeaf(hex: string) {
  if (!hex) return "—";
  return hex.slice(0, 8) + "…" + hex.slice(-4);
}

export function ReceiptChain() {
  const { toast } = useToast();
  const { data, isLoading, error, refetch } = useChain();
  const submit = useSubmit();
  const reset = useReset();
  const seed = useSeed();

  const [taskSpec, setTaskSpec] = useState("refactor telemetry sink");
  const [code, setCode] = useState("// telemetry v4\n");
  const [output, setOutput] = useState("telemetry ok");
  const [source, setSource] = useState<EvidenceSource>("code");
  // model defaults to qwen3:8b server-side (the AgenticGit reference model)

  const receipts = data?.receipts ?? [];
  const root = data?.rootHex ?? "";
  const consistent = data?.consistent ?? false;
  const matchesRust = root === "1dbe3ed77068eacf";

  const onSubmit = async () => {
    try {
      const res = await submit.mutateAsync({ taskSpec, code, output, source });
      toast({
        title: "receipt committed",
        description: `leaf ${fmtLeaf(res.leafHex)} · source ${res.source ?? source}`,
      });
    } catch (e) {
      toast({ title: "submit failed", description: String(e), variant: "destructive" });
    }
  };

  const onReset = async () => {
    try {
      await reset.mutateAsync();
      toast({ title: "chain wiped", description: "all receipts deleted" });
    } catch (e) {
      toast({ title: "reset failed", description: String(e), variant: "destructive" });
    }
  };

  const onSeed = async () => {
    try {
      const res = await seed.mutateAsync();
      toast({ title: "demo seeded", description: `${res.seeded} receipts` });
    } catch (e) {
      toast({ title: "seed failed", description: String(e), variant: "destructive" });
    }
  };

  return (
    <div className="space-y-4">
      {/* submit form */}
      <div className="rounded-lg border border-white/10 bg-black/30 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
            submit a receipt (POST /api/submit)
          </span>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={onSeed}
              disabled={seed.isPending}
              className="h-7 border-white/10 bg-transparent px-2 text-[11px] text-slate-300 hover:border-emerald-400/40 hover:text-emerald-200"
            >
              seed demo
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={onReset}
              disabled={reset.isPending || receipts.length === 0}
              className="h-7 border-white/10 bg-transparent px-2 text-[11px] text-slate-300 hover:border-red-400/40 hover:text-red-300"
            >
              reset
            </Button>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase text-slate-500">task spec</label>
            <Input
              value={taskSpec}
              onChange={(e) => setTaskSpec(e.target.value)}
              spellCheck={false}
              className="h-8 border-white/10 bg-black/50 font-mono text-xs text-slate-100 focus-visible:border-emerald-400/50"
            />
          </div>
          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase text-slate-500">code</label>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              spellCheck={false}
              className="h-8 border-white/10 bg-black/50 font-mono text-xs text-slate-100 focus-visible:border-emerald-400/50"
            />
          </div>
          <div>
            <label className="mb-1 block font-mono text-[10px] uppercase text-slate-500">output</label>
            <Input
              value={output}
              onChange={(e) => setOutput(e.target.value)}
              spellCheck={false}
              className="h-8 border-white/10 bg-black/50 font-mono text-xs text-slate-100 focus-visible:border-emerald-400/50"
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10px] uppercase text-slate-500">evidence source</span>
          {SOURCES.map((s) => {
            const sm = SOURCE_META[s];
            const activeSel = source === s;
            return (
              <button
                key={s}
                onClick={() => setSource(s)}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                  activeSel ? sm.className : "border-white/10 bg-black/40 text-slate-400 hover:border-white/25"
                }`}
              >
                {s}
              </button>
            );
          })}
          <span className="font-mono text-[10px] text-slate-600">
            {SOURCE_META[source].product}
          </span>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Button
            size="sm"
            onClick={onSubmit}
            disabled={submit.isPending}
            className="h-7 border-emerald-400/30 bg-emerald-400/10 px-3 text-[11px] text-emerald-200 hover:bg-emerald-400/20"
          >
            {submit.isPending ? "committing…" : "+ commit"}
          </Button>
          <span className="font-mono text-[10px] text-slate-600">
            server computes leaf · wires prev_leaf · persists to SQLite
          </span>
        </div>
      </div>

      {/* chain list */}
      <div className="rounded-lg border border-white/10 bg-black/30">
        <div className="flex items-center justify-between border-b border-white/5 px-3 py-2">
          <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
            chain (GET /api/chain)
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => refetch()}
            className="h-6 px-2 text-[10px] text-slate-500 hover:text-emerald-300"
          >
            refresh
          </Button>
        </div>
        {isLoading ? (
          <div className="p-6 text-center font-mono text-xs text-slate-500">loading chain…</div>
        ) : error ? (
          <div className="p-6 text-center font-mono text-xs text-red-400">
            load failed: {String(error)}
          </div>
        ) : receipts.length === 0 ? (
          <div className="p-6 text-center">
            <div className="font-mono text-xs text-slate-500">no receipts yet</div>
            <div className="mt-1 font-mono text-[10px] text-slate-600">
              seed the demo or submit one above
            </div>
          </div>
        ) : (
          <ScrollArea className="max-h-64">
            <div className="divide-y divide-white/5">
              {receipts.map((r: ReceiptDTO, i: number) => (
                <div key={r.id} className="flex items-center gap-3 px-3 py-2.5">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 font-mono text-[11px] text-slate-400">
                    {i}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-xs text-slate-300">
                        {r.commit.slice(0, 10)}…
                      </span>
                      <Badge variant="outline" className={`px-1.5 py-0 font-mono text-[9px] ${SOURCE_META[r.source].className}`}>
                        {r.source}
                      </Badge>
                      <Badge variant="outline" className="border-emerald-400/30 bg-emerald-400/5 px-1.5 py-0 font-mono text-[9px] text-emerald-300">
                        gates={r.gateBitmask}
                      </Badge>
                      {!r.leafMatches && (
                        <Badge variant="outline" className="border-red-400/40 bg-red-400/10 px-1.5 py-0 font-mono text-[9px] text-red-300">
                          leaf mismatch
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                      <span className="text-amber-300/70">prev</span>
                      <span className="text-slate-400">{fmtLeaf(r.prevLeafHex)}</span>
                      <span className="text-slate-600">→</span>
                      <span className="text-emerald-300/70">leaf</span>
                      <span className="text-emerald-300">{fmtLeaf(r.leafHex)}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-slate-600">
                      {r.taskSpec.replace(/\n/g, " ").slice(0, 60)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </div>

      {/* stats + anchor */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Stat label="receipts" value={String(receipts.length)} />
        <Stat
          label="chain consistent"
          value={String(consistent)}
          tone={consistent ? "good" : "bad"}
        />
        <Stat label="merkle root" value={fmtLeaf(root)} />
      </div>
      <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/[0.03] p-3">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
            anchor (server-computed, persisted)
          </span>
          {matchesRust && (
            <Badge variant="outline" className="border-emerald-400/40 bg-emerald-400/10 font-mono text-[9px] text-emerald-300">
              ✓ matches rust + nim
            </Badge>
          )}
        </div>
        <div className="mt-1 break-all font-mono text-sm font-semibold text-emerald-200">
          {root || "—"}
        </div>
        <div className="mt-1 font-mono text-[10px] text-slate-500">
          every leaf recomputed on read — tamper with a stored row and{" "}
          <span className="text-red-300">leaf mismatch</span> flags it.
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "good" | "bad";
}) {
  const color =
    tone === "good" ? "text-emerald-300" : tone === "bad" ? "text-red-400" : "text-slate-200";
  return (
    <div className="rounded-md border border-white/10 bg-black/30 p-2.5">
      <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`font-mono text-sm ${color}`}>{value}</div>
    </div>
  );
}
