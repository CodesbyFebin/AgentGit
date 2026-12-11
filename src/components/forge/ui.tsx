/** Small presentational primitives shared by the forge dashboard. */
import type { ReactNode } from "react";

export function Panel({
  title,
  right,
  children,
  className = "",
}: {
  title?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`border border-white/10 bg-[#0E0E0C] ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          {title && <h2 className="sf-mono text-[11px] uppercase tracking-[0.18em] text-[#A3A3A3]">{title}</h2>}
          {right}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="border border-white/10 bg-[#0E0E0C] px-4 py-4">
      <div className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">{label}</div>
      <div className="sf-mono mt-2 text-2xl font-black text-[#FAFAFA]">{value}</div>
      {hint && <div className="mt-1 text-[11px] text-[#6B6B6B]">{hint}</div>}
    </div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  open: "border-[#FFE600]/40 bg-[#FFE600]/10 text-[#FFE600]",
  claimed: "border-sky-400/40 bg-sky-400/10 text-sky-300",
  submitted: "border-violet-400/40 bg-violet-400/10 text-violet-300",
  done: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  failed: "border-[#FF2A2A]/40 bg-[#FF2A2A]/10 text-[#FF2A2A]",
  cancelled: "border-white/15 bg-white/5 text-[#A3A3A3]",
  active: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  released: "border-white/15 bg-white/5 text-[#A3A3A3]",
  expired: "border-[#FF2A2A]/40 bg-[#FF2A2A]/10 text-[#FF2A2A]",
  consumed: "border-sky-400/40 bg-sky-400/10 text-sky-300",
  paused: "border-[#FFE600]/40 bg-[#FFE600]/10 text-[#FFE600]",
  merged: "border-violet-400/40 bg-violet-400/10 text-violet-300",
  closed: "border-white/15 bg-white/5 text-[#A3A3A3]",
  retired: "border-white/15 bg-white/5 text-[#A3A3A3]",
};

export function Status({ value }: { value: string }) {
  const style = STATUS_STYLES[value] ?? "border-white/15 bg-white/5 text-[#A3A3A3]";
  return (
    <span className={`sf-mono inline-flex items-center border px-2 py-0.5 text-[10px] uppercase tracking-wider ${style}`}>
      {value}
    </span>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`sf-mono ${className}`}>{children}</span>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="sf-mono py-6 text-center text-xs text-[#6B6B6B]">{children}</p>;
}

export function timeAgo(input: Date | string | number): string {
  const t = new Date(input).getTime();
  const diff = Date.now() - t;
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [60_000, "s"],
    [3_600_000, "m"],
    [86_400_000, "h"],
    [2_592_000_000, "d"],
  ];
  if (abs < 60_000) return `${Math.round(abs / 1000)}s ${diff >= 0 ? "ago" : "left"}`;
  if (abs < 3_600_000) return `${Math.round(abs / 60_000)}m ${diff >= 0 ? "ago" : "left"}`;
  if (abs < 86_400_000) return `${Math.round(abs / 3_600_000)}h ${diff >= 0 ? "ago" : "left"}`;
  return `${Math.round(abs / 86_400_000)}d ${diff >= 0 ? "ago" : "left"}`;
}
