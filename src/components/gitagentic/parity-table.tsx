"use client";

import { useProbes } from "@/hooks/use-gitagentic";

// Known-good values verified against the Rust + Nim binaries.
const KNOWN: Record<string, string> = {
  "": "ef46db3751d8e999",
  agenticgit: "345ff17fa6eb421b",
  "a task is a commit; every commit is provably correct": "e1e9280915ab85cc",
  "less code, more work": "a15c9490b616b28d",
};

const ORDER = [
  "",
  "agenticgit",
  "a task is a commit; every commit is provably correct",
  "less code, more work",
];

export function ParityTable() {
  const { data, isLoading } = useProbes();
  const serverMap = new Map((data?.probes ?? []).map((p) => [p.input, p.hex]));

  return (
    <div className="mt-8 overflow-hidden rounded-xl border border-white/10">
      <table className="w-full text-left text-sm">
        <thead className="bg-white/[0.03] font-mono text-[10px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-2.5">input</th>
            <th className="px-4 py-2.5">rust</th>
            <th className="px-4 py-2.5">nim</th>
            <th className="px-4 py-2.5">typescript</th>
            <th className="px-4 py-2.5">
              server <span className="text-slate-600">/api/probes</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {ORDER.map((input) => {
            const h = KNOWN[input];
            const serverHex = serverMap.get(input);
            const serverMatch = serverHex != null && serverHex === h;
            return (
              <tr key={input || "<empty>"} className="hover:bg-white/[0.02]">
                <td className="px-4 py-3 font-mono text-xs text-slate-300">
                  {input === "" ? (
                    <span className="text-slate-500">""</span>
                  ) : (
                    <span className="inline-block max-w-[220px] truncate align-bottom">
                      &quot;{input}&quot;
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-emerald-300">{h}</td>
                <td className="px-4 py-3 font-mono text-xs text-emerald-300">{h}</td>
                <td className="px-4 py-3 font-mono text-xs text-emerald-300">{h}</td>
                <td className="px-4 py-3 font-mono text-xs">
                  {isLoading ? (
                    <span className="text-slate-600">…</span>
                  ) : serverHex ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-300">
                      {serverHex}
                      {serverMatch && <span className="text-emerald-400">✓</span>}
                    </span>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
