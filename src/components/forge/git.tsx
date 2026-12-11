"use client";

/** Client pieces for the Git forge: create repo, copy clone URL, verify receipt. */
import { useRouter } from "next/navigation";
import { useState } from "react";

const inputClass =
  "w-full border border-white/15 bg-[#0A0A0A] px-3 py-2 sf-mono text-sm text-[#FAFAFA] outline-none placeholder:text-[#5A5A5A] focus:border-[#FFE600]/70";
const buttonClass =
  "sf-mono inline-flex items-center justify-center gap-2 border border-[#FFE600] bg-[#FFE600] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#0A0A0A] transition hover:bg-[#FAFAFA] disabled:opacity-40";

export function CreateRepoForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [visibility, setVisibility] = useState("private");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/git/repos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description, visibility }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) throw new Error(data.error || "failed");
      setName("");
      setDescription("");
      router.refresh();
      router.push(`/dashboard/repos/${data.repo.owner}/${data.repo.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">repository name</span>
          <input className={inputClass} required value={name} onChange={(e) => setName(e.target.value)} placeholder="project" />
        </label>
        <label className="block">
          <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">visibility</span>
          <select className={inputClass} value={visibility} onChange={(e) => setVisibility(e.target.value)}>
            <option value="private">private — key required to clone</option>
            <option value="public">public — anyone can clone</option>
          </select>
        </label>
      </div>
      <label className="block">
        <span className="sf-mono mb-1.5 block text-[10px] uppercase tracking-[0.18em] text-[#A3A3A3]">description</span>
        <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="what lives in this repository" />
      </label>
      {error && <p className="sf-mono border border-[#FF2A2A]/40 bg-[#FF2A2A]/10 px-3 py-2 text-xs text-[#FF2A2A]">{error}</p>}
      <button className={buttonClass} disabled={busy}>
        {busy ? "initialising…" : "create bare repository →"}
      </button>
    </form>
  );
}

export function CloneField({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="sf-mono min-w-0 flex-1 break-all border border-white/15 bg-[#0A0A0A] px-3 py-2 text-[11px] text-[#FAFAFA]">
        {url}
      </code>
      <button
        type="button"
        className="sf-mono border border-white/20 px-2 py-2 text-[10px] uppercase tracking-wider text-[#A3A3A3] hover:border-[#FFE600]/60 hover:text-[#FFE600]"
        onClick={() => {
          navigator.clipboard?.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "copied" : "copy"}
      </button>
    </div>
  );
}

export function VerifyReceiptButton({ owner, repo, id }: { owner: string; repo: string; id: string }) {
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        className="sf-mono border border-white/20 px-2 py-1 text-[10px] uppercase tracking-wider text-[#FAFAFA] hover:border-[#FFE600]/60 hover:text-[#FFE600] disabled:opacity-40"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const res = await fetch(`/api/git/repos/${owner}/${repo}/receipts/${id}/verify`, { method: "POST" });
            const data = await res.json();
            if (!res.ok || data.ok === false) throw new Error(data.error || "failed");
            const v = data.verification;
            setState({ ok: v.verified, text: v.verified ? "verified" : (v.reasons.join(",") || "invalid") });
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
    </span>
  );
}
