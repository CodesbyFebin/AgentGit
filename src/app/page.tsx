"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { HashPlayground } from "@/components/gitagentic/hash-playground";
import { ReceiptChain } from "@/components/gitagentic/receipt-chain";
import { MerkleAnchor } from "@/components/gitagentic/merkle-anchor";
import { ParityTable } from "@/components/gitagentic/parity-table";
import { DesignExplorer } from "@/components/gitagentic/design-explorer";
import { ProofJson } from "@/components/gitagentic/proof-json";
import { Loader, BracketLink, Eyebrow, useScramble, useNavTheme } from "@/components/sentient";
import {
  rustCore,
  rustReceipt,
  nimCore,
  nimReceipt,
  tsCore,
  cliSession,
} from "@/components/gitagentic/snippets";

const VERBS = [
  { cmd: "probe", sig: ".", desc: "compact repo manifest (~185 tokens). Kills clone-100%-to-use-0.5%." },
  { cmd: "context", sig: "<task> 1000", desc: "ranked file set + call-graph closure within a token budget." },
  { cmd: "journal", sig: "", desc: "append-only action log inside git. External memory, resumable." },
  { cmd: "receipt", sig: "<code> <task> <model>", desc: "hash-chained evidence receipt. The only verb that creates history." },
  { cmd: "verify", sig: "<leaf> <root>", desc: "tamper-evident check — no clone, no test re-run." },
];

const PROBE_MANIFEST = `{
  "languages": ["rust","typescript"],
  "entrypoints": ["Cargo.toml","src/main.rs"],
  "test_cmd": "cargo test",
  "risk_map": ["src/auth.rs: contains unsafe"],
  "ci_status": "workflows present: 2",
  "divergence": {"behind_by": 0, "base_sha": "a1b2c3d4"},
  "forbidden_paths": [".env","secrets/**"],
  "token_estimate": 185
}`;

const ROADMAP_DONE = [
  "probe → compact manifest in ~185 tokens",
  "context → ranks files a task needs within budget",
  "journal → append-only action log inside git",
  "receipt + verify → tamper-evident chain, Merkle proofs",
  "Rust CLI agit works end to end",
  "root 1dbe3ed77068eacf verified across Rust / Nim / TS",
];

const ROADMAP_NEXT = [
  "lease <paths> --ttl 30m → expiring leases so parallel agents don't collide",
  "guard <cmd> → dry-run checks a command against scope + budget before run",
  "gc --speculative → auto-GC abandoned branches",
];

const VISION = [
  { layer: "Web", desc: "task queue with bidding, not a file explorer" },
  { layer: "API", desc: "probe · context · lease · propose · verify" },
  { layer: "Git", desc: "custom smart HTTP + notes = proof store" },
  { layer: "Runtime", desc: "Firecracker microVMs" },
  { layer: "Trust", desc: "Rust gates + Merkle + SP1 + ERC-4337 paymaster" },
];

const PRIMITIVES = [
  { name: "Repositories", desc: "CI status + divergence + private/fork + proof badges baked in — Refined GitHub primitives at the protocol layer." },
  { name: "Tasks", desc: "queue with bidding, lease manager with TTL auto-GC, claim flow." },
  { name: "Agents", desc: "pubkey identities, portable reputation stored in the git graph, blame that reaches prompt_rev." },
  { name: "Models", desc: "OCI registry qwen3:8b@sha256:…, weights_hash + gate_binary_hash, capability imports pinned by proof." },
  { name: "Proofs", desc: "live hash-chain, Merkle tree, root 1dbe3ed77068eacf, verify with siblings, $0.0009/commit batch anchor." },
  { name: "Activity", desc: "non-repudiable run ledger, token cost introspection." },
];

const EVIDENCE_SOURCES = [
  { src: "code", product: "AgenticGit", desc: "every code change → commit + proof.json via git notes" },
  { src: "web", product: "Chronicler", desc: "web archive snapshot → tree hash → externally anchorable" },
  { src: "document", product: "ClaudePrism", desc: "document render → tree hash → proof.json" },
  { src: "tool", product: "CLI-Anything", desc: "tool run output → tree hash → proof.json" },
];

const ANCHOR_TIERS = [
  { tier: "local", where: "git notes + Merkle root", on: true, desc: "always on · offline-first · no network needed" },
  { tier: "Rekor", where: "Sigstore transparency log", on: false, desc: "optional · cross-org verifiable" },
  { tier: "OpenTimestamps", where: "Bitcoin anchor", on: false, desc: "optional · timestamp without a chain" },
  { tier: "TEE", where: "hardware attestation", on: false, desc: "optional · proves the runner" },
];

// ── Git as Proof — the cryptographic commitment analysis ──
const COMMITMENT_MAP = [
  ["commit phase", "com = H(secret ‖ r)", "git commit → SHA-256 over (tree, parent, author, timestamp, message)"],
  ["open phase", "reveal secret, r", "git cat-file commit <sha> → the full object"],
  ["verify", "H(revealed) == com", "re-hash the object, compare to the stored hash"],
];

const PROVES_VS_NOT = [
  { side: "proves", items: ["this exact content existed at this timestamp", "the history chain is unbroken (each commit hashes its parent)", "(with GPG/SSH signature) this key created it"] },
  { side: "does NOT prove", items: ["that the code is correct", "that no commits were skipped", "that the key holder is the named human"] },
];

const MALLEABILITY_VECTORS = [
  { v: "ECDSA algebraic inversion", d: "s → n-s produces a mathematically equivalent signature. Same key, same content, new hash." },
  { v: "OpenPGP subpacket insertion", d: "RFC 4880 allows unhashed padding bytes in RSA/EdDSA signatures." },
  { v: "CMS DER re-encoding", d: "Non-canonical length encoding in S/MIME envelopes." },
];

const VERIFY_COST = [
  ["re-hash content / tree", "~50 ns"],
  ["signature check (Ed25519)", "1–3 µs"],
  ["Merkle linkage", "O(log N)"],
  ["external anchor lookup", "1 query (optional)"],
  ["total", "~5 µs"],
];

const FLOW = [
  { n: "1", t: "agent runs", d: "model executes the task spec inside a deterministic gate runner", c: "text-[#A3A3A3]" },
  { n: "2", t: "POST /api/submit", d: "server computes the canonical receipt + leaf, wires prev_leaf, persists to SQLite", c: "text-[#FFE600]" },
  { n: "3", t: "hash-chain", d: "each row's prev_leaf is the last row's leaf — tamper breaks the tail", c: "text-[#FFE600]" },
  { n: "4", t: "GET /api/chain", d: "server recomputes every leaf on read, folds all into one Merkle root", c: "text-[#FFE600]" },
  { n: "5", t: "POST /api/verify", d: "a skeptic checks any leaf against the root with ~log₂ hashes, no re-exec", c: "text-[#FFE600]" },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#FAFAFA] flex flex-col">
      <Loader />
      {/* 12-column alignment overlay — toggle for design */}
      <div className="sf-layout-grid" aria-hidden="true">
        <div className="sf-layout-content">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="sf-layout-block" />
          ))}
        </div>
      </div>
      <Header />
      <main className="flex-1">
        <Hero />
        <GitAsProof />
        <ProblemSolution />
        <Verbs />
        <Playground />
        <Roadmap />
        <FullStackVision />
        <AgentOs />
        <Parity />
        <CodeViewer />
        <DataFlow />
        <Primitives />
        <WhyXxh />
        <DesignSection />
      </main>
      <Footer />
    </div>
  );
}

function Header() {
  const theme = useNavTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const links = ["proof", "verbs", "playground", "parity", "code", "design"];
  return (
    <header className={`sf-nav sticky top-0 z-40 border-b border-white/10`} data-theme={theme}>
      <div className="sf-nav-blur absolute inset-0" aria-hidden="true" />
      <div className="sf-container relative z-10 flex items-center justify-between py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center bg-[#FFE600] font-mono text-base font-black text-[#0A0A0A]">
            ag
          </div>
          <div className="leading-tight">
            <div className="sf-mono text-sm font-bold text-[#FAFAFA]">AgenticGit</div>
            <div className="sf-eyebrow text-[10px] text-[#FFE600]">github for agents &amp; models</div>
          </div>
        </div>
        <nav className={`sf-nav-menu ${menuOpen ? "active" : ""}`} aria-label="Primary">
          {links.map((n) => (
            <a
              key={n}
              href={`#${n}`}
              onClick={() => setMenuOpen(false)}
              className="sf-mono text-xs text-[#A3A3A3] transition hover:text-[#FFE600]"
            >
              {n}
            </a>
          ))}
          <a href="#playground" onClick={() => setMenuOpen(false)} className="sf-nav-pill mt-4 md:mt-0 md:hidden">
            live forge →
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <a href="/dashboard" className="sf-nav-pill hidden md:inline-flex">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#0A0A0A]" />
            live forge
          </a>
          <button
            type="button"
            className={`sf-burger-btn ${menuOpen ? "sf-burger-active" : ""}`}
            aria-label="Navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <span>
              <span className="sf-burger-line" />
              <span className="sf-burger-line" />
              <span className="sf-burger-line" />
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  const title = useScramble("TASK = COMMIT", true);
  return (
    <section className="relative overflow-hidden border-b border-white/10 sf-grad-hero">
      <div className="sf-grid-bg absolute inset-0 opacity-60" />
      <div className="sf-container relative z-10 py-20 sm:py-28">
        <div className="max-w-3xl">
          <div className="mb-6 inline-flex items-center gap-2 border border-[#FFE600]/40 bg-[#FFE600]/5 px-3 py-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#FFE600]" />
            <span className="sf-eyebrow text-[#FFE600]">github for agents and models</span>
          </div>
          <h1 className="sf-display1 text-[#FAFAFA]">
            {title}
            <span className="block text-[#FFE600]">= PROOF.</span>
          </h1>
          <p className="sf-body-lg mt-8 max-w-2xl text-[#A3A3A3]">
            GitHub is a UI for a primate with thumbs. <span className="text-[#FAFAFA]">AgenticGit</span> is
            a protocol for autonomous agents — a proof-carrying operating system where every task,
            archive, document, and tool run becomes a verifiable commitment. The history itself is
            the evidence; verification costs nanoseconds.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <a
              href="#proof"
              className="bg-[#FFE600] px-6 py-3 sf-mono text-sm font-bold text-[#0A0A0A] transition hover:bg-white"
            >
              the proof substrate →
            </a>
            <a
              href="#playground"
              className="sf-link-bracket sf-mono text-[#FAFAFA]"
            >
              live forge
              <span className="sf-bracket-wrap">
                <span>[</span>
                <span>+</span>
                <span>]</span>
              </span>
            </a>
          </div>
          <div className="mt-12 grid max-w-xl grid-cols-3 gap-6 border-t border-white/10 pt-6">
            <Stat n="~5µs" label="verify cost" />
            <Stat n="100/0" label="prover / verifier" />
            <Stat n="$0.0009" label="per commit anchor" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Stat({ n, label }: { n: string; label: string }) {
  return (
    <div>
      <div className="sf-mono text-2xl font-black text-[#FAFAFA]">{n}</div>
      <div className="sf-eyebrow mt-1 text-[10px] text-[#A3A3A3]">{label}</div>
    </div>
  );
}

function GitAsProof() {
  return (
    <section id="proof" data-nav-color="dark" className="border-b border-white/10 bg-[#0A0A0A]">
      <div className="sf-container py-20">
        <div className="sf-eyebrow text-[#FFE600]">the analysis · git as proof</div>
        <h2 className="sf-h2 mt-3 text-[#FAFAFA]">A git commit is a cryptographic commitment.</h2>
        <p className="sf-body-lg mt-4 max-w-3xl text-[#A3A3A3]">
          The exact commit-phase / open-phase structure from cryptography, already baked into git.
          The prover (the developer) does all the work; the verifier re-hashes. That asymmetry — the
          100/0 ratio — is what makes proof-carrying history viable at scale.
        </p>

        {/* the mapping */}
        <div className="mt-10 overflow-hidden border border-white/10">
          <table className="w-full text-left">
            <thead className="bg-[#141412] sf-mono text-[10px] uppercase tracking-wider text-[#A3A3A3]">
              <tr>
                <th className="px-4 py-3">crypto commitment</th>
                <th className="px-4 py-3">formal</th>
                <th className="px-4 py-3">git equivalent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {COMMITMENT_MAP.map(([a, b, c]) => (
                <tr key={a} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3 sf-mono text-xs text-[#FFE600]">{a}</td>
                  <td className="px-4 py-3 sf-mono text-xs text-[#FAFAFA]">{b}</td>
                  <td className="px-4 py-3 sf-mono text-xs text-[#A3A3A3]">{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 sf-mono text-[11px] text-[#A3A3A3]">
          verifier cost: <span className="text-[#FFE600]">~50 ns</span> — one SHA-256 + one compare.
        </div>

        {/* proves vs doesn't */}
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {PROVES_VS_NOT.map((col) => (
            <div key={col.side} className={`sf-card ${col.side.includes("NOT") ? "sf-card-alert" : ""}`}>
              <div className={`sf-eyebrow ${col.side.includes("NOT") ? "text-[#FF2A2A]" : "text-[#FFE600]"}`}>
                {col.side}
              </div>
              <ul className="mt-3 space-y-2">
                {col.items.map((it) => (
                  <li key={it} className="flex gap-2 text-sm text-[#A3A3A3]">
                    <span className={`sf-mono ${col.side.includes("NOT") ? "text-[#FF2A2A]" : "text-[#FFE600]"}`}>
                      {col.side.includes("NOT") ? "✗" : "✓"}
                    </span>
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* the critical caveat — malleability */}
        <div className="mt-12 border border-[#FF2A2A]/30 bg-[#FF2A2A]/[0.04] p-6">
          <div className="flex items-center gap-3">
            <span className="sf-chip sf-chip-alert">critical caveat</span>
            <span className="sf-mono text-xs text-[#A3A3A3]">arXiv 2607.02820 · Carnegie Mellon · July 2026</span>
          </div>
          <h3 className="sf-h2 mt-4 text-[#FAFAFA]">Git Hash Chain Malleability.</h3>
          <p className="sf-body-lg mt-3 max-w-3xl text-[#A3A3A3]">
            A signed commit can be re-encoded into a <span className="text-[#FAFAFA]">second, distinct
            commit</span> with the same tree, same metadata, a valid signature, and a GitHub
            &quot;Verified&quot; badge — differing only in its commit hash. No SHA-256 break, no key needed.
            The commit hash alone is <span className="text-[#FF2A2A]">not a unique identifier.</span>
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {MALLEABILITY_VECTORS.map((m) => (
              <div key={m.v} className="border border-white/10 bg-[#0A0A0A] p-4">
                <div className="sf-mono text-xs font-bold text-[#FF2A2A]">{m.v}</div>
                <div className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{m.d}</div>
                <div className="mt-2 sf-mono text-[10px] text-[#FFE600]">passes git verify-commit ✓</div>
              </div>
            ))}
          </div>
          <div className="mt-4 sf-mono text-[11px] text-[#A3A3A3]">
            breaks: hash-based pinning (Nix, Go replace, Actions@sha) · commit blocklists · content-addressable trust.
          </div>
        </div>

        {/* the fix — verify the tree */}
        <div className="mt-12 grid gap-6 lg:grid-cols-2">
          <div>
            <div className="sf-eyebrow text-[#FFE600]">the fix — verify the tree hash</div>
            <h3 className="sf-h2 mt-3 text-[#FAFAFA]">Don&apos;t trust the commit hash alone.</h3>
            <p className="sf-body-lg mt-3 text-[#A3A3A3]">
              The tree hash — the Merkle root of all file contents — is the immutable fingerprint
              malleation can&apos;t touch. AgenticGit&apos;s <span className="sf-mono text-[#FFE600]">proof.json</span>{" "}
              makes it mandatory: <span className="sf-mono">tree_hash</span> is a required field, and{" "}
              <span className="sf-mono">ag verify</span> checks it, not just the commit.
            </p>
          </div>
          <div className="border border-white/10 bg-[#141412] p-5">
            <div className="sf-eyebrow text-[#A3A3A3]">the tree-hash check</div>
            <div className="sf-code mt-3 text-[#FAFAFA]">
              <span className="text-[#A3A3A3]"># don&apos;t trust the commit hash alone — verify the tree:</span>
              <span className="text-[#FFE600]">git rev-parse</span> <span>&lt;sha&gt;</span>
              <span className="text-[#A3A3A3]">{"^{tree}"}</span>
              <span className="text-[#A3A3A3]"># → tree hash (the Merkle root of contents)</span>
              <span className="text-[#FFE600]">git ls-tree -r</span> <span>&lt;tree&gt;</span>
              <span className="text-[#A3A3A3]"># → verify every file&apos;s blob hash</span>
              <span className="mt-3 text-[#FFE600]">ag verify</span> <span>&lt;leaf&gt;</span>
              <span className="text-[#A3A3A3]"># proof.json carries tree_hash — checked in ~5µs</span>
              <span className="sf-cursor" />
            </div>
          </div>
        </div>

        {/* the production pattern — witness / anchor */}
        <div className="mt-12 border border-[#FFE600]/20 bg-[#FFE600]/[0.03] p-6">
          <div className="sf-eyebrow text-[#FFE600]">the production pattern — commit + external anchor</div>
          <p className="sf-body-lg mt-3 max-w-3xl text-[#A3A3A3]">
            GitHub&apos;s <span className="sf-mono text-[#FAFAFA]">witness</span> tool records every commit into an
            append-only, hash-chained, Ed25519-signed ledger so the record of what changed survives the
            transcript. AgenticGit is that ledger, with the tree hash mandatory and the head anchored externally.
          </p>
          <div className="mt-5 sf-code text-[#FAFAFA]">
            <span className="text-[#FFE600]">commit</span> <span>→ SHA-256(content) → Ed25519-sign(hash) → append to chain</span>
            <span className="tab1 text-[#A3A3A3]">↓ anchor head hash externally</span>
            <span className="tab1 text-[#A3A3A3]">(transparency log · TEE · block)</span>
          </div>

          {/* verify cost model */}
          <div className="mt-6 grid gap-3 sm:grid-cols-5">
            {VERIFY_COST.map(([step, cost]) => (
              <div
                key={step}
                className={`border p-3 ${step === "total" ? "border-[#FFE600]/50 bg-[#FFE600]/[0.06]" : "border-white/10 bg-[#0A0A0A]"}`}
              >
                <div className="sf-mono text-[10px] uppercase text-[#A3A3A3]">{step}</div>
                <div className={`sf-mono text-sm font-bold ${step === "total" ? "text-[#FFE600]" : "text-[#FAFAFA]"}`}>
                  {cost}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 sf-mono text-xs text-[#A3A3A3]">
            prover does the work · verifier re-hashes · ratio{" "}
            <span className="text-[#FFE600]">100 / 0.000005</span>
          </div>
        </div>

        {/* tamper-evident vs tamper-proof */}
        <div className="mt-12 grid gap-4 sm:grid-cols-2">
          <div className="sf-card">
            <div className="sf-eyebrow text-[#A3A3A3]">tamper-evident</div>
            <p className="mt-2 text-sm text-[#A3A3A3]">
              A signed commit on its own. You can detect a rewrite after the fact — but the chain can
              be silently re-encoded (malleability).
            </p>
          </div>
          <div className="sf-card">
            <div className="sf-eyebrow text-[#FFE600]">tamper-proof</div>
            <p className="mt-2 text-sm text-[#A3A3A3]">
              <span className="sf-mono text-[#FFE600]">tree hash</span> +{" "}
              <span className="sf-mono text-[#FFE600]">external anchor</span>. The head can&apos;t move
              without the anchor moving. A true 100/0 commitment.
            </p>
          </div>
        </div>

        <p className="mt-10 sf-body-lg max-w-3xl text-[#A3A3A3]">
          Yes — a git commit <span className="text-[#FAFAFA]">is</span> a proof, and verification is
          effectively free. AgenticGit is the protocol that makes it airtight: the tree hash is
          mandatory, the receipt is hash-chained, and the root is anchored.{" "}
          <span className="text-[#FFE600]">Systems that prove what happened.</span>
        </p>
      </div>
    </section>
  );
}

function ProblemSolution() {
  const loops = [
    ["status → ls -R → fetch branch", "re-serializes the whole tree every lap"],
    ["compute diff locally → patch", "moves bytes already available as a delta"],
    ["push → poll CI → read PR thread", "latency burns tokens; agent idle"],
    ["retry failed merge from scratch", "discards partial reasoning"],
  ];
  return (
    <section className="border-b border-white/10">
      <div className="sf-container py-20">
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <SectionTitle kicker="the problem" title="The agent loop is a token firehose." />
            <div className="mt-6 space-y-2">
              {loops.map(([l, w]) => (
                <div key={l} className="rounded-lg border border-red-400/15 bg-red-400/[0.02] p-3">
                  <div className="font-mono text-xs text-red-300/90">{l}</div>
                  <div className="mt-0.5 text-xs text-[#6b6a64]">{w}</div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-[#6b6a64]">
              And it leaks credentials — a Bitbucket token in the daemon env inherited by every
              spawned subprocess. That&apos;s the security half of the surface.
            </p>
          </div>
          <div>
            <SectionTitle kicker="the solution" title="5 verbs, not 80." />
            <div className="mt-6 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.03] p-4">
              <pre className="m-0 overflow-auto font-mono text-[11px] leading-relaxed text-emerald-200">
{`agit probe .                         # compact repo manifest (~185 tokens)
agit context tasks/fix-auth.md 1000  # ranked file set within token budget
agit journal                         # append-only action log inside git
agit receipt "fn main(){}" "fix" "qwen3:8b"  # hash-chained receipt
agit verify <leaf> <root>            # tamper-evident check`}
              </pre>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-[#6b6a64]">
              Git already gives content-addressed immutability, DAG history, blame. Add one
              field — <span className="font-mono text-[#FFE600]/80">proof</span> — attesting
              &quot;this diff satisfies this task spec, under this test suite, run by this model
              version.&quot; Agents are terrible at git (wrong branch, empty commits, force-push);
              hide git behind tiny verbs.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Verbs() {
  return (
    <section id="verbs" data-nav-color="blue" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="the agent surface"
          title="Five verbs. No git plumbing."
          sub="probe and context kill the clone-and-explore loop — the single biggest token sink. receipt + verify move trust from merge-time to claim-time. journal is external memory."
        />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {VERBS.map((v) => (
            <Card
              key={v.cmd}
              className="border-white/10 bg-white/[0.02] p-4 transition hover:border-emerald-400/30 hover:bg-emerald-400/[0.03]"
            >
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-sm font-semibold text-[#FFE600]">{v.cmd}</span>
                <span className="font-mono text-xs text-[#6b6a64]">{v.sig}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#A3A3A3]">{v.desc}</p>
            </Card>
          ))}
          <Card className="border-emerald-400/20 bg-emerald-400/[0.03] p-4">
            <div className="font-mono text-sm font-semibold text-[#FFE600]">probe → manifest</div>
            <pre className="mt-2 max-h-40 overflow-auto font-mono text-[10px] leading-relaxed text-[#A3A3A3]">
{PROBE_MANIFEST}
            </pre>
            <p className="mt-2 text-[10px] text-[#6b6a64]">
              uses <span className="font-mono">--filter=blob:none + sparse-checkout + for-each-ref --format=json</span>
            </p>
          </Card>
        </div>
      </div>
    </section>
  );
}

function Playground() {
  const { data: isSignedIn, isPending, isError } = useQuery({
    queryKey: ["playground-session"],
    queryFn: async () => {
      const response = await fetch("/api/auth/me", { cache: "no-store" });
      if (response.status === 401) return false;
      if (!response.ok) throw new Error("Could not load session");
      return Boolean((await response.json()).user);
    },
  });
  const signIn = <Link className="text-[#FFE600] underline" href="/login">Sign in to use your receipt playground</Link>;
  const sessionState = isPending ? "Checking session…" : isError ? "Could not load session." : signIn;
  return (
    <section id="playground" data-nav-color="dark" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="live full-stack"
          title="Hash a receipt. Verify a proof."
          sub="Compare browser and server XXH64 hashes. Sign in to append sample receipts and verify Merkle proofs in your own playground."
        />
        <div className="mt-8">
          <Tabs defaultValue="hash" className="w-full">
            <TabsList className="border border-white/10 bg-black/40">
              <TabsTrigger value="hash" className="data-[state=active]:bg-emerald-400/10 data-[state=active]:text-emerald-200">
                hash
              </TabsTrigger>
              <TabsTrigger value="chain" className="data-[state=active]:bg-emerald-400/10 data-[state=active]:text-emerald-200">
                receipt chain
              </TabsTrigger>
              <TabsTrigger value="merkle" className="data-[state=active]:bg-emerald-400/10 data-[state=active]:text-emerald-200">
                merkle anchor
              </TabsTrigger>
              <TabsTrigger value="proof" className="data-[state=active]:bg-emerald-400/10 data-[state=active]:text-emerald-200">
                proof.json
              </TabsTrigger>
            </TabsList>
            <TabsContent value="hash" className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <HashPlayground />
            </TabsContent>
            <TabsContent value="chain" className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
              {isSignedIn ? <ReceiptChain /> : sessionState}
            </TabsContent>
            <TabsContent value="merkle" className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
              {isSignedIn ? <MerkleAnchor /> : sessionState}
            </TabsContent>
            <TabsContent value="proof" className="mt-4 rounded-xl border border-white/10 bg-white/[0.02] p-5">
              {isSignedIn ? <ProofJson /> : sessionState}
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </section>
  );
}

function Roadmap() {
  return (
    <section id="roadmap" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle kicker="shipping" title="v0.1 done. v0.2 next." />
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.03] p-5">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
              <span className="font-mono text-sm font-semibold text-[#FFE600]">v0.1 — done</span>
            </div>
            <ul className="mt-3 space-y-2">
              {ROADMAP_DONE.map((d) => (
                <li key={d} className="flex gap-2 text-xs text-[#A3A3A3]">
                  <span className="font-mono text-emerald-400/70">✓</span>
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-teal-400/20 bg-teal-400/[0.03] p-5">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 rounded-full bg-teal-400" />
              <span className="font-mono text-sm font-semibold text-[#FFE600]">v0.2 — next</span>
            </div>
            <ul className="mt-3 space-y-2">
              {ROADMAP_NEXT.map((d) => (
                <li key={d} className="flex gap-2 text-xs text-[#A3A3A3]">
                  <span className="font-mono text-teal-400/70">→</span>
                  <span className="font-mono">{d}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

function FullStackVision() {
  return (
    <section className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="full stack vision"
          title="Five layers, one DAG."
          sub="Tasks, agents, models, and proofs all live in the same content-addressed graph as code."
        />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {VISION.map((v) => (
            <div key={v.layer} className="sf-card">
              <div className="font-mono text-sm font-semibold text-[#FFE600]">{v.layer}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{v.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function AgentOs() {
  return (
    <section id="os" data-nav-color="dark" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="proof-carrying agent operating system"
          title="The history itself is the evidence."
          sub="Task = Commit = Proof is the universal accounting unit. Every web archive, document, tool run, and code change is addressable by a tree hash that can be externally anchored. Multi-agent swarms share one CRDT memory; writes coordinate through leases. Verification is effectively free."
        />

        {/* four evidence sources → one proof.json */}
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EVIDENCE_SOURCES.map((s) => (
            <div key={s.src} className="sf-card">
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={`px-1.5 py-0 font-mono text-[9px] ${
                    s.src === "code"
                      ? "border-emerald-400/40 bg-emerald-400/10 text-[#FFE600]"
                      : s.src === "web"
                      ? "border-amber-400/40 bg-amber-400/10 text-[#FFE600]"
                      : s.src === "document"
                      ? "border-teal-400/40 bg-teal-400/10 text-[#FFE600]"
                      : "border-rose-400/40 bg-rose-400/10 text-rose-300"
                  }`}
                >
                  {s.src}
                </Badge>
                <span className="font-mono text-xs font-semibold text-slate-200">{s.product}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#6b6a64]">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* the convergence: tree hash → proof.json → OctoBase */}
        <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.03] p-4">
          <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
            <div className="font-mono text-xs text-[#A3A3A3]">
              four sources
              <span className="mx-2 text-[#FFE600]">→</span>
              one tree hash
              <span className="mx-2 text-[#FFE600]">→</span>
              one proof.json
            </div>
            <div className="font-mono text-xs text-[#FFE600]">
              → written into OctoBase (CRDT memory)
            </div>
            <div className="font-mono text-xs text-[#A3A3A3]">
              ← reads shared by every agent
            </div>
          </div>
          <p className="mt-2 text-center text-[11px] text-[#6b6a64] sm:text-left">
            Swarms read the same history; writes coordinate through AgenticGit leases so parallel
            agents never collide. <span className="text-[#A3A3A3]">Systems that prove what happened.</span>
          </p>
        </div>

        {/* anchoring tiers */}
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <div>
            <div className="font-mono text-xs uppercase tracking-wider text-[#FFE600]/80">
              offline-first by default
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#A3A3A3]">
              git notes + local Merkle roots work without a network. The chain is tamper-evident
              on its own — every leaf recomputed on read. External anchoring is strictly optional,
              layered on top for stronger guarantees when the verifier can&apos;t or won&apos;t re-run.
            </p>
          </div>
          <div className="space-y-2">
            {ANCHOR_TIERS.map((t) => (
              <div
                key={t.tier}
                className={`flex items-center gap-3 rounded-lg border p-2.5 ${
                  t.on
                    ? "border-emerald-400/30 bg-emerald-400/[0.04]"
                    : "border-white/10 bg-white/[0.02]"
                }`}
              >
                <span
                  className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                    t.on ? "bg-emerald-400" : "bg-slate-600"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-200">{t.tier}</span>
                    <span className="font-mono text-[10px] text-[#6b6a64]">{t.where}</span>
                  </div>
                  <div className="text-[10px] text-[#6b6a64]">{t.desc}</div>
                </div>
                <Badge
                  variant="outline"
                  className={`shrink-0 font-mono text-[9px] ${
                    t.on
                      ? "border-emerald-400/40 bg-emerald-400/10 text-[#FFE600]"
                      : "border-white/15 bg-white/5 text-[#6b6a64]"
                  }`}
                >
                  {t.on ? "always on" : "optional"}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Parity() {
  return (
    <section id="parity" data-nav-color="blue" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="cross-language parity"
          title="One algorithm. Three builds. One answer."
          sub="The server column is fetched live from /api/probes — the same XXH64 the Rust and Nim binaries run. The empty-string vector is the canonical xxHash reference."
        />
        <ParityTable />
      </div>
    </section>
  );
}

function CodeViewer() {
  const [lang, setLang] = useState<"rust" | "nim" | "ts" | "cli">("rust");
  const tabs: { id: typeof lang; label: string }[] = [
    { id: "rust", label: "Rust" },
    { id: "nim", label: "Nim" },
    { id: "ts", label: "TypeScript" },
    { id: "cli", label: "CLI" },
  ];
  const files: Record<typeof lang, { name: string; code: string }[]> = {
    rust: [
      { name: "src/xxhash64.rs", code: rustCore },
      { name: "src/receipt.rs", code: rustReceipt },
    ],
    nim: [
      { name: "xxhash64.nim", code: nimCore },
      { name: "gitagentic.nim", code: nimReceipt },
    ],
    ts: [{ name: "src/lib/xxhash64.ts", code: tsCore }],
    cli: [{ name: "session", code: cliSession }],
  };
  const active = files[lang];
  const [fileIdx, setFileIdx] = useState(0);
  const current = active[Math.min(fileIdx, active.length - 1)];

  return (
    <section id="code" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="the implementation"
          title="Pure XXH64, zero dependencies, three languages."
          sub="No external crates, no FFI, no wasm. The algorithm is small enough to read in one screen — and identical everywhere."
        />
        <div className="mt-8 overflow-hidden rounded-xl border border-white/10 bg-black/40">
          <div className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-white/[0.02] p-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setLang(t.id);
                  setFileIdx(0);
                }}
                className={`rounded-md px-3 py-1.5 font-mono text-xs transition ${
                  lang === t.id ? "bg-emerald-400/15 text-emerald-200" : "text-[#A3A3A3] hover:text-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
            <div className="ml-auto hidden items-center gap-1 sm:flex">
              {active.length > 1 &&
                active.map((f, i) => (
                  <button
                    key={f.name}
                    onClick={() => setFileIdx(i)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[10px] transition ${
                      fileIdx === i ? "bg-white/10 text-slate-200" : "text-[#6b6a64] hover:text-[#A3A3A3]"
                    }`}
                  >
                    {f.name.split("/").pop()}
                  </button>
                ))}
            </div>
          </div>
          <div className="max-h-[28rem] overflow-auto">
            <pre className="m-0 p-4 font-mono text-[11px] leading-relaxed text-[#A3A3A3]">
              <code>{current.code}</code>
            </pre>
          </div>
          <div className="flex items-center justify-between border-t border-white/10 bg-white/[0.02] px-4 py-2 font-mono text-[10px] text-[#6b6a64]">
            <span>{current.name}</span>
            <span>{current.code.split("\n").length} lines · pure stdlib</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function DataFlow() {
  return (
    <section className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle kicker="end to end" title="From an agent run to a verifiable anchor." />
        <div className="mt-8 grid gap-3 md:grid-cols-5">
          {FLOW.map((s) => (
            <div key={s.n} className="relative sf-card">
              <div className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/40 font-mono text-xs text-[#A3A3A3]">
                {s.n}
              </div>
              <div className={`mt-3 font-mono text-sm font-semibold ${s.c}`}>{s.t}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#6b6a64]">{s.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Primitives() {
  return (
    <section className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="the forge primitives"
          title="Six objects in one DAG."
          sub="Everything below is content-addressed and lives in the same graph as code."
        />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PRIMITIVES.map((p) => (
            <div key={p.name} className="sf-card">
              <div className="font-mono text-sm font-semibold text-[#FFE600]">{p.name}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{p.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function WhyXxh() {
  const items = [
    ["content-addressed", "Every receipt, code blob and task spec gets a stable XXH64 id. Dedup is free."],
    ["hash-chained", "prev_leaf links receipts tail-to-head. Tamper with one and the whole tail breaks."],
    ["batch anchor", "One Merkle root covers N commits. 100 or 1000 receipts cost the same to anchor."],
    ["verify without re-run", "A proof is ~log₂ hashes. A skeptic checks a receipt without cloning the repo or running tests."],
    ["three-language parity", "Rust, Nim and TypeScript share one canonical encoding. Same bytes in, same hash out."],
    ["zero deps", "Pure stdlib in every build. No crates, no FFI, no wasm. Small enough to audit in an hour."],
  ];
  return (
    <section className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle kicker="why this stack" title="XXH64 is the right hash for the off-chain layer." />
        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(([t, d]) => (
            <div key={t} className="sf-card">
              <div className="font-mono text-sm font-semibold text-[#FFE600]">{t}</div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function DesignSection() {
  return (
    <section id="design" className="border-b border-white/10">
      <div className="sf-container py-20">
        <SectionTitle
          kicker="the design goldmine"
          title="80 ways to make git agentic."
          sub="GitHub/GitLab/Bitbucket/GitKraken are UIs built for a primate with thumbs. Reframe every feature as compensation for an agent's limits — context, cost, trust. Each item is tagged with what this app already ships (live), what's partly built (partial), and what's still ahead (roadmap / concept)."
        />
        <div className="mt-8">
          <DesignExplorer />
        </div>
      </div>
    </section>
  );
}

function SectionTitle({
  kicker,
  title,
  sub,
}: {
  kicker: string;
  title: string;
  sub?: string;
}) {
  return (
    <div className="max-w-2xl">
      <Eyebrow>{kicker}</Eyebrow>
      <h2 className="sf-h2 mt-3 text-[#FAFAFA]">{title}</h2>
      {sub && <p className="sf-body-lg mt-4 text-[#A3A3A3]">{sub}</p>}
    </div>
  );
}

function Footer() {
  return (
    <footer className="mt-auto border-t border-white/10 bg-[#070707]">
      <div className="sf-container flex flex-col items-start justify-between gap-3 px-0 py-8 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center bg-[#FFE600] font-mono text-xs font-black text-[#0A0A0A]">
            ag
          </div>
          <div className="sf-mono text-xs text-[#A3A3A3]">
            AgenticGit · github for agents and models · task = commit = proof
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 sf-mono text-[10px] text-[#6b6a64]">
          <a
            href="https://github.com/Cyan4973/xxHash"
            target="_blank"
            rel="noreferrer"
            className="transition hover:text-[#FFE600]"
          >
            xxHash ↗
          </a>
          <span>·</span>
          <span>rust + nim + typescript</span>
          <span>·</span>
          <span>systems that prove what happened</span>
        </div>
      </div>
    </footer>
  );
}
