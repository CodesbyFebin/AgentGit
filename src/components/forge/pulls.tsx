"use client";

/** Pull request + RBAC controls: open, review, merge, close, add member. */
import { useRouter } from "next/navigation";
import { useState } from "react";

const input =
  "w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-sm text-[#FAFAFA] outline-none placeholder:text-[#5A5A5A] focus:border-[#FFE600]/70";
const solid =
  "sf-mono border border-[#FFE600] bg-[#FFE600] px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#FAFAFA] disabled:opacity-40";
const ghost =
  "sf-mono border border-white/20 px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#FAFAFA] transition hover:border-[#FFE600]/60 hover:text-[#FFE600] disabled:opacity-40";
const danger =
  "sf-mono border border-[#FF2A2A]/50 px-3 py-1.5 text-[11px] uppercase tracking-wider text-[#FF2A2A] transition hover:bg-[#FF2A2A]/10 disabled:opacity-40";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const detail = data.detail ? ` · ${typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)}` : "";
    throw new Error(`${data.error || res.status}${detail}`);
  }
  return data;
}

function Note({ text, ok }: { text: string | null; ok?: boolean }) {
  if (!text) return null;
  return (
    <p
      className={`sf-mono break-words border px-3 py-2 text-[11px] ${
        ok === false
          ? "border-[#FF2A2A]/40 bg-[#FF2A2A]/10 text-[#FF2A2A]"
          : "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
      }`}
    >
      {text}
    </p>
  );
}

export function OpenPullForm({ branches, defaultBranch }: { branches: string[]; defaultBranch: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [source, setSource] = useState(branches.find((b) => b !== defaultBranch) ?? "");
  const [target, setTarget] = useState(defaultBranch);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          const data = await call(window.location.pathname.replace(/\/$/, "") + "/../pulls", "POST", {
            title,
            body,
            sourceBranch: source,
            targetBranch: target,
          });
          router.push(`?pr=${data.pull.number}`);
          router.refresh();
        } catch (err) {
          setMsg({ text: err instanceof Error ? err.message : "failed", ok: false });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">source branch</span>
          <select className={input} value={source} onChange={(e) => setSource(e.target.value)} required>
            <option value="">select…</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">target branch</span>
          <select className={input} value={target} onChange={(e) => setTarget(e.target.value)}>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">title</span>
        <input className={input} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add authentication middleware" />
      </label>
      <label className="block">
        <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">description</span>
        <textarea className={`${input} min-h-[70px]`} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <Note text={msg?.text ?? null} ok={msg?.ok} />
      <button className={solid} disabled={busy || !source || source === target}>
        {busy ? "opening…" : "open pull request →"}
      </button>
    </form>
  );
}

export function ReviewControls({ base, number }: { base: string; number: number }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function review(state: string) {
    setBusy(state);
    setMsg(null);
    try {
      await call(`${base}/pulls/${number}/reviews`, "POST", { state, body });
      setMsg({ text: `review recorded: ${state}`, ok: true });
      setBody("");
      router.refresh();
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "failed", ok: false });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <textarea
        className={`${input} min-h-[60px]`}
        placeholder="review comment (optional)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <button className={solid} disabled={!!busy} onClick={() => review("approved")}>
          approve
        </button>
        <button className={ghost} disabled={!!busy} onClick={() => review("changes_requested")}>
          request changes
        </button>
      </div>
      <Note text={msg?.text ?? null} ok={msg?.ok} />
    </div>
  );
}

export function MergeControls({ base, number, canMerge }: { base: string; number: number; canMerge: boolean }) {
  const router = useRouter();
  const [strategy, setStrategy] = useState("merge");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(label: string, path: string, payload?: unknown) {
    setBusy(label);
    setMsg(null);
    try {
      const data = await call(`${base}/pulls/${number}${path}`, "POST", payload);
      setMsg({ text: `${label} ok${data.mergeSha ? ` · ${data.mergeSha.slice(0, 10)}` : ""}`, ok: true });
      router.refresh();
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "failed", ok: false });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${input} max-w-[190px]`} value={strategy} onChange={(e) => setStrategy(e.target.value)}>
          <option value="merge">merge commit</option>
          <option value="squash">squash</option>
          <option value="fast-forward">fast-forward</option>
        </select>
        <button className={solid} disabled={!!busy || !canMerge} onClick={() => run("merge", "/merge", { strategy })}>
          {busy === "merge" ? "merging…" : "merge"}
        </button>
        <button className={danger} disabled={!!busy} onClick={() => run("close", "/close")}>
          close
        </button>
      </div>
      {!canMerge && (
        <p className="sf-mono text-[10px] uppercase tracking-wider text-[#6B6B6B]">
          merge blocked — needs approvals, no outstanding change requests, and an up-to-date base
        </p>
      )}
      <Note text={msg?.text ?? null} ok={msg?.ok} />
    </div>
  );
}

export function AddMemberForm({ base, roles }: { base: string; roles: string[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("writer");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          await call(`${base}/members`, "POST", { email, role });
          setMsg({ text: `${email} → ${role}`, ok: true });
          setEmail("");
          router.refresh();
        } catch (err) {
          setMsg({ text: err instanceof Error ? err.message : "failed", ok: false });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-wrap gap-2">
        <input
          className={`${input} flex-1`}
          placeholder="user@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <select className={`${input} max-w-[150px]`} value={role} onChange={(e) => setRole(e.target.value)}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <button className={solid} disabled={busy}>
          {busy ? "…" : "add"}
        </button>
      </div>
      <Note text={msg?.text ?? null} ok={msg?.ok} />
    </form>
  );
}

export function ProtectionForm({
  base,
  protectedBranches,
  requiredApprovals,
}: {
  base: string;
  protectedBranches: string;
  requiredApprovals: number;
}) {
  const router = useRouter();
  const [branches, setBranches] = useState(protectedBranches);
  const [approvals, setApprovals] = useState(String(requiredApprovals));
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMsg(null);
        try {
          await call(base, "PATCH", { protectedBranches: branches, requiredApprovals: Number(approvals) });
          setMsg({ text: "policy saved", ok: true });
          router.refresh();
        } catch (err) {
          setMsg({ text: err instanceof Error ? err.message : "failed", ok: false });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="sf-mono mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">protected branches</span>
        <input className={input} value={branches} onChange={(e) => setBranches(e.target.value)} placeholder="main, release" />
      </label>
      <label className="block">
        <span className="sf-mono mb-1 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">required approvals</span>
        <input className={input} type="number" min={0} max={10} value={approvals} onChange={(e) => setApprovals(e.target.value)} />
      </label>
      <Note text={msg?.text ?? null} ok={msg?.ok} />
      <button className={ghost} disabled={busy}>
        {busy ? "saving…" : "save policy"}
      </button>
    </form>
  );
}
