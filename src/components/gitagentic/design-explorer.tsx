"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  BUCKETS,
  LOOP_INVENTORY,
  REFRAME,
  STATUS_META,
  type Status,
} from "@/lib/design";

function countByStatus(items: { status: Status }[]) {
  const c: Record<Status, number> = { live: 0, partial: 0, roadmap: 0, concept: 0 };
  for (const it of items) c[it.status]++;
  return c;
}

export function DesignExplorer() {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>(BUCKETS[0].key);

  const bucket = BUCKETS.find((b) => b.key === active) ?? BUCKETS[0];
  const counts = useMemo(() => countByStatus(bucket.items), [bucket]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bucket.items;
    return bucket.items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.reframe.toLowerCase().includes(q) ||
        (it.verb?.toLowerCase().includes(q) ?? false) ||
        (it.humanFeature?.toLowerCase().includes(q) ?? false)
    );
  }, [bucket, query]);

  const totalCount = BUCKETS.reduce((n, b) => n + b.items.length, 0);

  return (
    <div className="space-y-6">
      {/* reframe */}
      <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.03] p-5">
        <div className="font-mono text-xs uppercase tracking-wider text-emerald-300/80">
          the reframe
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-200 sm:text-base">
          {REFRAME.rule}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">{REFRAME.why}</p>
      </div>

      {/* loop inventory */}
      <div className="overflow-hidden rounded-xl border border-white/10">
        <div className="border-b border-white/10 bg-white/[0.03] px-4 py-2.5 font-mono text-xs uppercase tracking-wider text-slate-400">
          part 0 — the loop inventory (what&apos;s actually wrong today)
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-black/30 font-mono text-[10px] uppercase tracking-wider text-slate-600">
            <tr>
              <th className="px-4 py-2">existing loop</th>
              <th className="px-4 py-2">why it&apos;s wasteful for an agent</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {LOOP_INVENTORY.map((row) => (
              <tr key={row.loop} className="hover:bg-white/[0.02]">
                <td className="px-4 py-2.5 font-mono text-xs text-slate-300">{row.loop}</td>
                <td className="px-4 py-2.5 text-xs text-slate-500">{row.waste}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* bucket tabs */}
      <Tabs value={active} onValueChange={setActive}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList className="border border-white/10 bg-black/40">
            {BUCKETS.map((b) => (
              <TabsTrigger
                key={b.key}
                value={b.key}
                className="data-[state=active]:bg-emerald-400/10 data-[state=active]:text-emerald-200"
              >
                {b.title}
              </TabsTrigger>
            ))}
          </TabsList>
          <span className="font-mono text-[10px] text-slate-600">
            {totalCount} items across 5 buckets
          </span>
        </div>

        {BUCKETS.map((b) => (
          <TabsContent key={b.key} value={b.key} className="mt-4">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="max-w-xl">
                  <div className="font-mono text-sm font-semibold text-slate-100">{b.title}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{b.blurb}</p>
                </div>
                <Input
                  value={b.key === active ? query : ""}
                  onChange={(e) => {
                    setActive(b.key);
                    setQuery(e.target.value);
                  }}
                  placeholder={`search ${b.title}…`}
                  className="h-8 w-full border-white/10 bg-black/40 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus-visible:border-emerald-400/50 sm:w-56"
                />
              </div>

              {/* status legend */}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {(Object.keys(counts) as Status[]).map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-400"
                  >
                    <span className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_META[s].dot}`} />
                    {STATUS_META[s].label}
                    <span className="text-slate-600">{counts[s]}</span>
                  </span>
                ))}
              </div>

              {/* items */}
              <ScrollArea className="mt-4 max-h-[34rem]">
                <div className="grid gap-2 pr-2 sm:grid-cols-2">
                  {filtered.map((it) => (
                    <div
                      key={`${b.key}-${it.n}`}
                      className="group rounded-lg border border-white/10 bg-black/30 p-3 transition hover:border-emerald-400/30 hover:bg-emerald-400/[0.02]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-slate-600">{String(it.n).padStart(2, "0")}</span>
                          <span className="font-mono text-sm font-semibold text-slate-100">{it.title}</span>
                        </div>
                        <Badge
                          variant="outline"
                          className={`shrink-0 px-1.5 py-0 font-mono text-[9px] ${STATUS_META[it.status].className}`}
                        >
                          {STATUS_META[it.status].label}
                        </Badge>
                      </div>
                      {it.verb && (
                        <div className="mt-1.5 rounded bg-black/40 px-2 py-1 font-mono text-[10px] text-emerald-300/80">
                          {it.verb}
                        </div>
                      )}
                      {it.humanFeature && (
                        <div className="mt-1.5 font-mono text-[10px] text-slate-600">
                          was: {it.humanFeature}
                        </div>
                      )}
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{it.reframe}</p>
                    </div>
                  ))}
                </div>
                {filtered.length === 0 && (
                  <div className="py-8 text-center font-mono text-xs text-slate-600">
                    no items match &quot;{query}&quot;
                  </div>
                )}
              </ScrollArea>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
