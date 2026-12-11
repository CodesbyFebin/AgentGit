"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { xxh64Hex } from "@/lib/gitagentic";
import { useServerHash } from "@/hooks/use-gitagentic";

const PRESETS: { label: string; value: string }[] = [
  { label: '""', value: "" },
  { label: '"agenticgit"', value: "agenticgit" },
  { label: '"a task is a commit…"', value: "a task is a commit; every commit is provably correct" },
  { label: '"less code, more work"', value: "less code, more work" },
];

export function HashPlayground() {
  const [text, setText] = useState("agenticgit");

  // instant client-side hash (the browser's own XXH64)
  const clientHex = useMemo(() => {
    try {
      return xxh64Hex(text);
    } catch {
      return "—";
    }
  }, [text]);

  // debounced server hash (POST /api/hash) — proves parity with the server
  const serverQuery = useServerHash(text);
  const serverHex = serverQuery.data?.hex;
  const serverMatch = serverHex != null && serverHex === clientHex;

  const byteLen = useMemo(() => new TextEncoder().encode(text).length, [text]);

  return (
    <div className="space-y-5">
      <div>
        <label className="mb-2 block font-mono text-xs uppercase tracking-wider text-emerald-300/80">
          input (UTF-8 bytes hashed)
        </label>
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className="border-white/10 bg-black/40 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus-visible:border-emerald-400/50 focus-visible:ring-emerald-400/20"
          placeholder="type anything…"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <Badge variant="outline" className="border-white/10 bg-white/5 font-mono text-[10px] text-slate-300">
            {byteLen} bytes
          </Badge>
          <span className="text-slate-500">·</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              onClick={() => setText(p.value)}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-emerald-400/20 bg-emerald-400/[0.03] p-4">
        <div className="mb-1 flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-emerald-300/80">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
          XXH64 (seed = 0)
        </div>
        <div className="break-all font-mono text-lg font-semibold text-emerald-200 sm:text-xl">
          {clientHex}
        </div>
      </div>

      {/* client vs server parity */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-white/10 bg-black/30 p-2.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            browser (client)
          </div>
          <div className="break-all font-mono text-xs text-emerald-300">{clientHex}</div>
        </div>
        <div className="rounded-md border border-white/10 bg-black/30 p-2.5">
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
            server (POST /api/hash)
            {serverQuery.isFetching && (
              <span className="text-slate-600">…</span>
            )}
            {serverMatch && (
              <span className="text-emerald-400">✓</span>
            )}
          </div>
          <div className="break-all font-mono text-xs text-emerald-300">
            {serverHex ?? "—"}
          </div>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        The browser hashes instantly; the server recomputes the same XXH64 via{" "}
        <span className="font-mono text-emerald-300/80">POST /api/hash</span>. Identical by
        construction — the empty-string vector{" "}
        <span className="font-mono text-emerald-300">ef46db3751d8e999</span> is the canonical
        xxHash reference.
      </p>
    </div>
  );
}
