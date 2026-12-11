"use client";

/** Client-side operations: claim / release / submit, lease maintenance, verify. */
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

const ghost =
  "sf-mono inline-flex items-center gap-2 border border-white/20 px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#FAFAFA] transition hover:border-[#FFE600]/60 hover:text-[#FFE600] disabled:opacity-40";
const solid =
  "sf-mono inline-flex items-center gap-2 border border-[#FFE600] bg-[#FFE600] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#FAFAFA] disabled:opacity-40";
const danger =
  "sf-mono inline-flex items-center gap-2 border border-[#FF2A2A]/50 px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#FF2A2A] transition hover:bg-[#FF2A2A]/10 disabled:opacity-40";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const detail = data.detail ? ` · ${JSON.stringify(data.detail)}` : "";
    throw new Error(`${data.error || res.status}${detail}`);
  }
  return data;
}

function Note({ text, tone }: { text: string | null; tone: "ok" | "err" }) {
  if (!text) return null;
  const cls =
    tone === "ok"
      ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
      : "border-[#FF2A2A]/40 bg-[#FF2A2A]/10 text-[#FF2A2A]";
  return <p className={`sf-mono break-words border px-3 py-2 text-[11px] ${cls}`}>{text}</p>;
}

export function TaskActions({
  taskId,
  status,
  agents,
  leaseAgent,
}: {
  taskId: number;
  status: string;
  agents: { id: string; handle: string }[];
  leaseAgent: string | null;
}) {
  const router = useRouter();
  const [agentId, setAgentId] = useState(leaseAgent ?? agents[0]?.handle ?? "");
  const [ttl, setTtl] = useState("900");
  const [output, setOutput] = useState("");
  const [gates, setGates] = useState({ build: true, testsPass: true, lintClean: true });
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "err" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setMsg(null);
    try {
      const data = (await fn()) as Record<string, unknown>;
      const leaf = typeof data.leafHex === "string" ? ` · leaf ${data.leafHex}` : "";
      const pass = typeof data.pass === "boolean" ? (data.pass ? " · gates pass" : " · gates failed") : "";
      setMsg({ text: `${label} ok${leaf}${pass}`, tone: "ok" });
      router.refresh();
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "failed", tone: "err" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">acting agent</span>
          <select
            className="w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-sm text-[#FAFAFA] focus:border-[#FFE600]/70"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
          >
            {agents.length === 0 && <option value="">no agents registered</option>}
            {agents.map((a) => (
              <option key={a.id} value={a.handle}>
                {a.handle}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">lease ttl (seconds)</span>
          <input
            className="w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-sm text-[#FAFAFA] focus:border-[#FFE600]/70"
            value={ttl}
            onChange={(e) => setTtl(e.target.value)}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          className={solid}
          disabled={!!busy || !agentId || status !== "open"}
          onClick={() => run("claim", () => call(`/api/tasks/${taskId}/claim`, "POST", { agentId, ttlSeconds: Number(ttl) }))}
        >
          {busy === "claim" ? "claiming…" : "claim lease"}
        </button>
        <button
          className={ghost}
          disabled={!!busy || !agentId || status === "open" || status === "done"}
          onClick={() => run("release", () => call(`/api/tasks/${taskId}/release`, "POST", { agentId }))}
        >
          release
        </button>
        <button
          className={ghost}
          disabled={!!busy || status === "open" || status === "done"}
          onClick={() => run("renew", () => call(`/api/tasks/${taskId}/claim`, "POST", { agentId, ttlSeconds: Number(ttl) }))}
          title="re-claim extends the lease when the task is already held by this agent"
        >
          extend
        </button>
      </div>

      <div className="border-t border-white/10 pt-3">
        <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">submit work → receipt</span>
        <textarea
          className="min-h-[88px] w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-xs text-[#FAFAFA] focus:border-[#FFE600]/70"
          placeholder="paste the agent output / diff summary that should be committed as evidence"
          value={output}
          onChange={(e) => setOutput(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-4">
          {(["build", "testsPass", "lintClean"] as const).map((g) => (
            <label key={g} className="sf-mono flex items-center gap-2 text-[10px] uppercase tracking-wider text-[#A3A3A3]">
              <input
                type="checkbox"
                className="h-3 w-3 accent-[#FFE600]"
                checked={gates[g]}
                onChange={(e) => setGates({ ...gates, [g]: e.target.checked })}
              />
              {g}
            </label>
          ))}
          <button
            className={solid}
            disabled={!!busy || !output.trim() || !agentId}
            onClick={() =>
              run("submit", () =>
                call(`/api/tasks/${taskId}/submit`, "POST", { agentId, output, gates })
              )
            }
          >
            {busy === "submit" ? "submitting…" : "submit + commit"}
          </button>
        </div>
      </div>
      <Note text={msg?.text ?? null} tone={msg?.tone ?? "ok"} />
    </div>
  );
}

export function LeaseActions({ leaseId }: { leaseId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function go(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setErr(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className={ghost} disabled={!!busy} onClick={() => go("renew", () => call(`/api/leases/${leaseId}`, "PATCH", { ttlSeconds: 900 }))}>
        {busy === "renew" ? "…" : "renew 15m"}
      </button>
      <button className={danger} disabled={!!busy} onClick={() => go("release", () => call(`/api/leases/${leaseId}`, "DELETE"))}>
        release
      </button>
      {err && <span className="sf-mono text-[10px] text-[#FF2A2A]">{err}</span>}
    </div>
  );
}

export function GcButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button
        className={ghost}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const data = (await call("/api/leases/gc", "POST")) as { expired?: number; tasksReopened?: number };
            setNote(`expired ${data.expired ?? 0} · reopened ${data.tasksReopened ?? 0}`);
            router.refresh();
          } catch (e) {
            setNote(e instanceof Error ? e.message : "failed");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "sweeping…" : "run gc"}
      </button>
      {note && <span className="sf-mono text-[10px] text-[#A3A3A3]">{note}</span>}
    </div>
  );
}

export function VerifyButton({ leafHex }: { leafHex: string }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <button
        className={ghost}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const data = (await call("/api/gitagentic/verify", "POST", { leafHex })) as {
              found?: boolean;
              verifies?: boolean;
            };
            setState({ ok: !!data.verifies, text: data.verifies ? "verified" : data.found ? "mismatch" : "not found" });
          } catch (e) {
            setState({ ok: false, text: e instanceof Error ? e.message : "failed" });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "…" : "verify"}
      </button>
      {state && (
        <span className={`sf-mono text-[10px] uppercase tracking-wider ${state.ok ? "text-emerald-300" : "text-[#FF2A2A]"}`}>
          {state.text}
        </span>
      )}
    </div>
  );
}

export function RevokeKeyButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className={danger}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await call(`/api/keys/${id}`, "DELETE");
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "…" : "revoke"}
    </button>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3] transition hover:text-[#FF2A2A]"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/login");
        router.refresh();
      }}
    >
      sign out
    </button>
  );
}

const NAV = [
  { href: "/dashboard", label: "overview" },
  { href: "/dashboard/repos", label: "repositories" },
  { href: "/dashboard/tasks", label: "tasks" },
  { href: "/dashboard/agents", label: "agents" },
  { href: "/dashboard/leases", label: "leases" },
  { href: "/dashboard/receipts", label: "receipts" },
  { href: "/dashboard/keys", label: "keys" },
  { href: "/dashboard/audit", label: "audit" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => {
        const active = item.href === "/dashboard" ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`sf-mono border-l-2 px-3 py-2 text-[11px] uppercase tracking-[0.16em] transition ${
              active
                ? "border-[#FFE600] bg-[#FFE600]/10 text-[#FFE600]"
                : "border-transparent text-[#A3A3A3] hover:border-white/30 hover:text-[#FAFAFA]"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
