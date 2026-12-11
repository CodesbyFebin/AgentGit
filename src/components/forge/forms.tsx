"use client";

/** Client forms: auth, task creation, agent creation, key minting. */
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

const inputClass =
  "w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-sm text-[#FAFAFA] outline-none placeholder:text-[#5A5A5A] focus:border-[#FFE600]/70";
const labelClass = "sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]";
const buttonClass =
  "sf-mono inline-flex items-center justify-center gap-2 border border-[#FFE600] bg-[#FFE600] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#FAFAFA] disabled:cursor-not-allowed disabled:opacity-40";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
    </label>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="sf-mono border border-[#FF2A2A]/40 bg-[#FF2A2A]/10 px-3 py-2 text-xs text-[#FF2A2A]">{message}</p>;
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post(`/api/auth/${mode}`, { email, password, name });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === "signup" && (
        <Field label="name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada" />
        </Field>
      )}
      <Field label="email">
        <input
          className={inputClass}
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </Field>
      <Field label="password">
        <input
          className={inputClass}
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="at least 8 characters"
        />
      </Field>
      <FormError message={error} />
      <button className={`${buttonClass} w-full`} disabled={busy}>
        {busy ? "working…" : mode === "login" ? "sign in →" : "create account →"}
      </button>
    </form>
  );
}

export function CreateTaskForm({ repos }: { repos: { id: string; slug: string }[] }) {
  const router = useRouter();
  const [repoId, setRepoId] = useState(repos[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [spec, setSpec] = useState("");
  const [scope, setScope] = useState("");
  const [priority, setPriority] = useState("2");
  const [reward, setReward] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/tasks", { repoId, title, spec, scope, priority: Number(priority), reward: Number(reward) });
      setTitle("");
      setSpec("");
      setScope("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="repository">
          <select className={inputClass} value={repoId} onChange={(e) => setRepoId(e.target.value)}>
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.slug}
              </option>
            ))}
          </select>
        </Field>
        <Field label="priority (1 high · 3 low)">
          <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
            <option value="1">1 · high</option>
            <option value="2">2 · normal</option>
            <option value="3">3 · low</option>
          </select>
        </Field>
      </div>
      <Field label="title">
        <input className={inputClass} required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="refactor auth middleware" />
      </Field>
      <Field label="task spec (the contract the agent is judged against)">
        <textarea
          className={`${inputClass} min-h-[96px]`}
          required
          value={spec}
          onChange={(e) => setSpec(e.target.value)}
          placeholder={"# goal\nExtract the session check into src/auth/session.ts…\n\n# gates\nbuild, tests, lint must pass"}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="write scope (comma separated paths)">
          <input className={inputClass} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="src/auth/, src/lib/session.ts" />
        </Field>
        <Field label="reward (tokens)">
          <input className={inputClass} type="number" min={0} value={reward} onChange={(e) => setReward(e.target.value)} />
        </Field>
      </div>
      <FormError message={error} />
      <button className={buttonClass} disabled={busy}>
        {busy ? "queuing…" : "queue task →"}
      </button>
    </form>
  );
}

export function CreateAgentForm() {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [model, setModel] = useState("qwen3:8b");
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setKey(null);
    try {
      const data = await post("/api/agents", { handle, model, issueKey: true });
      setKey(data.apiKey ?? null);
      setHandle("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="handle">
          <input className={inputClass} required value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="claude-prism-01" />
        </Field>
        <Field label="model">
          <input className={inputClass} value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
      </div>
      <FormError message={error} />
      <button className={buttonClass} disabled={busy}>
        {busy ? "registering…" : "register agent + key →"}
      </button>
      {key && (
        <div className="border border-[#FFE600]/40 bg-[#FFE600]/5 p-3">
          <p className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#FFE600]">api key — shown once</p>
          <code className="sf-mono mt-2 block break-all text-xs text-[#FAFAFA]">{key}</code>
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(key)}
            className="sf-mono mt-2 text-[10px] uppercase tracking-wider text-[#A3A3A3] underline hover:text-[#FAFAFA]"
          >
            copy
          </button>
        </div>
      )}
    </form>
  );
}

export function CreateKeyForm({ agents }: { agents: { id: string; handle: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [agentId, setAgentId] = useState("");
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setKey(null);
    try {
      const data = await post("/api/keys", { name, agentId: agentId || null });
      setKey(data.apiKey ?? null);
      setName("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="key name">
          <input className={inputClass} required value={name} onChange={(e) => setName(e.target.value)} placeholder="ci runner" />
        </Field>
        <Field label="bind to agent (optional)">
          <select className={inputClass} value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">— none (user key) —</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.handle}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <FormError message={error} />
      <button className={buttonClass} disabled={busy}>
        {busy ? "minting…" : "mint key →"}
      </button>
      {key && (
        <div className="border border-[#FFE600]/40 bg-[#FFE600]/5 p-3">
          <p className="sf-mono text-[10px] uppercase tracking-[0.18em] text-[#FFE600]">api key — shown once</p>
          <code className="sf-mono mt-2 block break-all text-xs text-[#FAFAFA]">{key}</code>
        </div>
      )}
    </form>
  );
}
