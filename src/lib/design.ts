/**
 * The GitAgentic design goldmine, structured.
 *
 * Source: the design doc — "GitHub/GitLab/Bitbucket/GitKraken are UIs built
 * for a primate with thumbs." The reframe rule:
 *
 *   Human feature  = compensation for a cognitive limit.
 *   Agent feature  = compensation for a context/cost/trust limit.
 *
 * Every item carries an implementation status tied to what this app actually
 * ships today (the XXH64 + Merkle + hash-chained receipt layer, exposed via
 * /api/submit, /api/chain, /api/verify, /api/attest):
 *   live     — built and running in this app
 *   partial  — a slice exists; the rest is roadmap
 *   roadmap  — designed, not yet built
 *   concept  — the edge / research frontier
 */

export type Status = "live" | "partial" | "roadmap" | "concept";

export interface DesignItem {
  n: number;
  title: string;
  humanFeature?: string;
  reframe: string;
  verb?: string;
  status: Status;
}

export interface Bucket {
  key: string;
  title: string;
  blurb: string;
  items: DesignItem[];
}

export const REFRAME = {
  rule:
    "Human feature = compensation for a cognitive limit. Agent feature = compensation for a context/cost/trust limit.",
  why: "Agents have no thumbs but do have a context window, a token budget, no persistent memory, and untrusted execution. Every feature below compensates for one of those.",
};

export const LOOP_INVENTORY: { loop: string; waste: string }[] = [
  { loop: "git status / ls -R to find files", waste: "Re-serializes the whole tree into context every lap" },
  { loop: "Fetch branch → compute diff locally → read diff", waste: "Moves bytes the agent already could have got as a delta" },
  { loop: "Poll CI until green", waste: "Pure latency burning turns; agent has nothing to do meanwhile" },
  { loop: "Read PR thread, reply, re-read thread", waste: "Conversation re-ingested per turn" },
  { loop: "Retry failed merge from scratch", waste: "Discards partial reasoning; no resumable state" },
  { loop: "git blame line-by-line archaeology", waste: "O(lines) context for what is a lookup" },
  { loop: "Repeated git log to remember what it did", waste: "External memory asked to substitute for a journal" },
  { loop: "Clone-to-understand-a-repo", waste: "~100% of bytes fetched for ~0.5% of signal" },
];

export const BUCKETS: Bucket[] = [
  {
    key: "features",
    title: "20 Features",
    blurb: "Product surface, reframed — the human feature → what it becomes when the user is an agent.",
    items: [
      { n: 1, title: "Branch as capability grant", humanFeature: "Branch list / dropdown", reframe: "Branch name encodes scope, budget, expiry, writable paths. No config file.", status: "roadmap" },
      { n: 2, title: "Worktree pool with lease semantics", humanFeature: "Worktrees for parallel work", reframe: "Agents check out a lease, TTL auto-releases; crash-safe by construction.", status: "roadmap" },
      { n: 3, title: "Proposal object", humanFeature: "Pull request", reframe: "Declarative intent + proof + revert plan, not a diff review page.", status: "partial" },
      { n: 4, title: "Gate contract", humanFeature: "Code review UI", reframe: "Machine-readable acceptance predicate (tests ∧ lint ∧ api-stable ∧ size≤N).", status: "partial" },
      { n: 5, title: "Task spec pointer", humanFeature: "Commit message", reframe: "Message becomes a hash-link to the natural-language task + model/version stamp.", status: "live" },
      { n: 6, title: "Attribution graph", humanFeature: "Blame", reframe: "Human vs. which model vs. which prompt revision authored each hunk.", status: "partial" },
      { n: 7, title: "Auto-blame-as-a-service", humanFeature: "Bisect", reframe: "Bisect wrapped as a first-class verb an agent can trigger mid-debug.", status: "roadmap" },
      { n: 8, title: "Semantic conflict resolution", humanFeature: "Merge conflict editor", reframe: "Reference-finding agent feeds the resolver; refuses to stage until checks pass.", status: "roadmap" },
      { n: 9, title: "Wait-free continuation", humanFeature: "CI status badge", reframe: "Park the agent, resume on event. Turns become zero-cost while blocked.", status: "concept" },
      { n: 10, title: "Threaded negotiation protocol", humanFeature: "PR comments", reframe: "Agents post counter-proposals, not prose. Diff-shaped replies.", status: "roadmap" },
      { n: 11, title: "Task queue with bidding", humanFeature: "Labels / milestones", reframe: "Agents claim issues by capability match and cost estimate.", status: "roadmap" },
      { n: 12, title: "Artifact attestation anchors", humanFeature: "Release tags", reframe: "Tag = signed commitment over build provenance.", status: "roadmap" },
      { n: 13, title: "Delegation chains", humanFeature: "CODEOWNERS", reframe: "Owner may be an agent with a budget and an escalation human.", status: "concept" },
      { n: 14, title: "Speculative branch", humanFeature: "Draft PR", reframe: "Cheap, invisible, garbage-collected if abandoned.", status: "roadmap" },
      { n: 15, title: "Delta narrative service", humanFeature: "Changelog generation", reframe: "Derived, never hand-written, versioned with the tree.", status: "roadmap" },
      { n: 16, title: "Graph as query language", humanFeature: "GitKraken commit graph", reframe: "Ask structural questions (\"what touched auth AND tests?\"), not render pixels.", status: "concept" },
      { n: 17, title: "Capability imports", humanFeature: "Submodules", reframe: "Depend on a behavior, pinned by proof, not a URL.", status: "concept" },
      { n: 18, title: "Sandbox fork with metered write-back", humanFeature: "Fork", reframe: "Fork is free, merging back is the paid/gated step.", status: "concept" },
      { n: 19, title: "Index-as-API for retrieval", humanFeature: "Search code", reframe: "Returns snippets + call graph edges, ranked, not file paths.", status: "roadmap" },
      { n: 20, title: "Non-repudiable run ledger", humanFeature: "Audit log", reframe: "Every agent action signed, replayable, attributable.", status: "live" },
    ],
  },
  {
    key: "functions",
    title: "20 Functions",
    blurb: "The CLI/API verbs you'd actually ship. Deliberately tiny — agents should need ~10 verbs, each returning bounded, structured output.",
    items: [
      { n: 1, title: "probe", verb: "probe <repo>", reframe: "Returns a manifest: languages, entrypoints, test cmd, risk map (~2KB). Replaces clone+status+log.", status: "roadmap" },
      { n: 2, title: "context", verb: "context <task>", reframe: "Minimal file set + call-graph closure needed for this task. Kills the clone-and-explore loop — the single biggest token sink.", status: "roadmap" },
      { n: 3, title: "journal", verb: "journal [--since]", reframe: "What THIS agent already did; external memory, resumable.", status: "partial" },
      { n: 4, title: "lease", verb: "lease <paths> --ttl 30m", reframe: "Exclusive write lease; conflicts refuse at claim time, not merge time. The loop that costs the most wall-clock.", status: "roadmap" },
      { n: 5, title: "guard", verb: "guard <cmd>", reframe: "Pre-flight: would this command violate scope/budget/policy? Dry-run.", status: "roadmap" },
      { n: 6, title: "propose", verb: "propose <task.md>", reframe: "Takes HEAD, spawns sandbox, returns a proposal id.", status: "partial" },
      { n: 7, title: "submit", verb: "submit", reframe: "Runs gates, emits a proof receipt beside the commit; refuses dirty/empty. The only verb that creates history.", status: "live" },
      { n: 8, title: "verify", verb: "verify [commit]", reframe: "Checks the proof WITHOUT cloning or running tests. The skeptical verifier wins.", status: "live" },
      { n: 9, title: "rebase --semantic", verb: "rebase --semantic", reframe: "AST-level rebase; conflicts reported as symbol collisions, not hunks.", status: "concept" },
      { n: 10, title: "resolve --auto", verb: "resolve <id> --auto", reframe: "Semantic merge with confidence score + escalation on low confidence.", status: "concept" },
      { n: 11, title: "bisect", verb: "bisect --test <cmd>", reframe: "Returns breaking commit + explanation, async job not a loop.", status: "roadmap" },
      { n: 12, title: "rewind", verb: "rewind <run> --to k", reframe: "Deterministic replay of an agent run from step k.", status: "concept" },
      { n: 13, title: "claim", verb: "claim <issue>", reframe: "Atomic claim with a bid (est. cost, est. diff size).", status: "roadmap" },
      { n: 14, title: "negotiate", verb: "negotiate <pr>", reframe: "Machine-negotiate: counter-patch instead of comment text.", status: "concept" },
      { n: 15, title: "handoff", verb: "handoff [--to human]", reframe: "Compresses current state into a resumable brief.", status: "roadmap" },
      { n: 16, title: "budget", verb: "budget [--check]", reframe: "Token/compute ceiling per task; hard stop, not a warning.", status: "roadmap" },
      { n: 17, title: "attest", verb: "attest <commit>", reframe: "Publish provenance: inputs, toolchain hash, gate binary hash. One Merkle root covers the batch.", status: "live" },
      { n: 18, title: "revoke", verb: "revoke <key|token>", reframe: "Kill a credential for one repo + one purpose (fixes the env-leak class).", status: "roadmap" },
      { n: 19, title: "gc --speculative", verb: "gc --speculative", reframe: "Collect abandoned branches/sandboxes; agents leak branches constantly.", status: "roadmap" },
      { n: 20, title: "explain", verb: "explain <diff>", reframe: "why-not: the cheapest justification for rejecting a change.", status: "concept" },
    ],
  },
  {
    key: "capabilities",
    title: "20 Capabilities",
    blurb: "System properties, not features. Features you build; capabilities the system has. These are the moat.",
    items: [
      { n: 1, title: "Token-bounded responses", reframe: "Every endpoint guarantees a max response size; truncation is principled (ranked), never silent.", status: "roadmap" },
      { n: 2, title: "Resumability", reframe: "Any operation can be interrupted and continued from a cursor. No restart-from-zero.", status: "roadmap" },
      { n: 3, title: "Idempotency by design", reframe: "Retrying submit() twice produces one commit. Agents retry constantly; assume it.", status: "partial" },
      { n: 4, title: "Deterministic replay", reframe: "Given a run id, reproduce byte-identical state. Prerequisite for proofs and blame.", status: "partial" },
      { n: 5, title: "Proof-carrying history", reframe: "Commits embed a verification artifact; history is machine-checkable without re-execution.", status: "live" },
      { n: 6, title: "Capability-scoped identity", reframe: "Credential = {repo, path-prefix, verb-set, TTL}. Not a global PAT.", status: "concept" },
      { n: 7, title: "Env isolation by default", reframe: "Forge tokens never enter agent subprocess environments — structurally, not by strip-list.", status: "concept" },
      { n: 8, title: "Push-based waiting", reframe: "Server resumes the agent. Zero polling. Kills the CI-wait loop dead.", status: "concept" },
      { n: 9, title: "Cost introspection", reframe: "Every call reports its own token/byte cost, so the agent can self-regulate.", status: "roadmap" },
      { n: 10, title: "Semantic addressing", reframe: "Address code by symbol/signature, not line number. Survives rebases.", status: "concept" },
      { n: 11, title: "Conflict pre-declaration", reframe: "Declare intended writes before writing; impossible plans rejected instantly.", status: "concept" },
      { n: 12, title: "Graduated trust", reframe: "Agent reputation accrues from accepted-proposal rate; unlocks wider scope automatically.", status: "concept" },
      { n: 13, title: "Reversibility as metadata", reframe: "Every proposal carries its own revert recipe and blast-radius estimate.", status: "roadmap" },
      { n: 14, title: "Multi-agent transactionality", reframe: "N agents can co-author one commit atomically, or none of them do.", status: "concept" },
      { n: 15, title: "Cross-forge abstraction", reframe: "Same verbs over GitHub/GitLab/Bitbucket/Forgejo despite wildly different auth models.", status: "concept" },
      { n: 16, title: "Provenance lineage", reframe: "Model, prompt rev, toolchain, seed recorded per change — the thing nobody standardizes yet.", status: "partial" },
      { n: 17, title: "Selective disclosure", reframe: "Prove a property about private code (\"all tests pass\") without shipping the code to the verifier.", status: "concept" },
      { n: 18, title: "Graceful degradation", reframe: "When out of budget, emit the best partial result + precise TODO, not a failure.", status: "roadmap" },
      { n: 19, title: "Human interrupt channel", reframe: "A human can pause/steer a running agent mid-task; the pause is itself a commit.", status: "concept" },
      { n: 20, title: "Self-describing repo", reframe: "Repo answers \"how do I change you safely?\" — test cmd, style rules, forbidden paths, machine-readable.", status: "roadmap" },
    ],
  },
  {
    key: "edge",
    title: "20 Things Nobody Thought Of",
    blurb: "The actual edge — the ones nobody has claimed yet. Ordered roughly by how soon this matters.",
    items: [
      { n: 1, title: "Git for agent runs, not just code", reframe: "Version control for the harness itself — every step stamped with harness version, gated patches, blame-per-metric. Unifying 'my code changed' and 'my agent changed' into one DAG.", status: "concept" },
      { n: 2, title: "Bisect applied to agent behavior", reframe: "Rewind a failed run to step k, fix one thing, re-run N times, measure which step caused failure — with a control arm so you don't blame luck.", status: "concept" },
      { n: 3, title: "Merge provenances, not code", reframe: "Two branches both valid; the interesting conflict is that their evidence disagrees.", status: "concept" },
      { n: 4, title: "why-not as a first-class API", reframe: "Rejection as a typed, machine-parseable object an agent can act on. Nothing does this today.", status: "concept" },
      { n: 5, title: "Budget-aware history", reframe: "Ask 'summarize the last month in ≤500 tokens, prioritized by relevance to task X.' History is currently all-or-nothing.", status: "concept" },
      { n: 6, title: "Leases instead of locks", reframe: "Time-boxed write claims with automatic GC. Git has no concept of 'I intend to touch src/auth/* for 30 minutes.'", status: "roadmap" },
      { n: 7, title: "Commit as a theorem", reframe: "(spec_hash, proof) attached to a commit. Gating proves it locally; nobody lets a third party verify remotely without re-running.", status: "partial" },
      { n: 8, title: "Repo-side prompt injection defense", reframe: "Prompts hide in filenames, commit messages, README badges, issue titles — all ingested into agent context. A sanitizer on the VCS boundary is an open niche.", status: "concept" },
      { n: 9, title: "Diff compression for retrieval", reframe: "Return a semantic diff ('function X now validates input') with the raw patch on demand. Two-tier diffs.", status: "concept" },
      { n: 10, title: "Anti-gaming gates", reframe: "Detect test-weakening as a distinct, high-severity class rather than lumping it in 'checks failed.'", status: "partial" },
      { n: 11, title: "Agent reputation as a git-native object", reframe: "Reputation stored in the repo graph, portable across forges, cryptographically linked to accepted work.", status: "concept" },
      { n: 12, title: "Time-travel context queries", reframe: "'What did this function look like when the last incident happened, and what was known then?' Temporal + causal combined.", status: "concept" },
      { n: 13, title: "Silent branch hygiene", reframe: "Agents create branches like confetti and never clean up. Auto-GC speculative branches with a reclaim policy nobody has built.", status: "roadmap" },
      { n: 14, title: "Negotiation grammar for PRs", reframe: "Structured moves (accept, counter{patch}, request{evidence}, escalate) so two agents converge without prose. Chess notation for code review.", status: "concept" },
      { n: 15, title: "A no-op detector", reframe: "Half of agent commits are churn — renames, formatting, comment drift. Detect and collapse semantically-null commits before they pollute history.", status: "concept" },
      { n: 16, title: "Credential-shaped attack surface as a product", reframe: "Scoped, single-purpose, non-viewable tokens are mandatory everywhere. Build the broker that makes this painless across forges.", status: "concept" },
      { n: 17, title: "Blame that reaches the prompt", reframe: "Attribution down to which prompt revision produced a hunk. git blame stops at the author; the real author is a prompt.", status: "concept" },
      { n: 18, title: "Merge-conflict difficulty prediction", reframe: "Score a pending merge before attempting it, using historical data. Route easy merges to cheap models, hard ones to expensive.", status: "concept" },
      { n: 19, title: "The forge as scheduler", reframe: "Since waiting is the dominant cost, the VCS becomes where jobs are queued, claimed, resumed — displacing CI runners.", status: "concept" },
      { n: 20, title: "Proof-of-non-revelation", reframe: "Prove an agent saw private data and didn't put it in the diff. Tractable with range proofs, and untouched.", status: "concept" },
    ],
  },
  {
    key: "gems",
    title: "Underrated Gems",
    blurb: "Plumbing that's been sitting there for 20 years and happens to be near-perfect for agents. The goldmine.",
    items: [
      { n: 1, title: "git cat-file / hash-object", reframe: "Content-addressed KV store with dedup, free. Most agent memory systems reinvent this badly.", status: "partial" },
      { n: 2, title: "git notes", reframe: "Attach arbitrary metadata to a commit without changing its hash. Perfect for proofs, scores, lineage. Almost nobody uses this.", status: "partial" },
      { n: 3, title: "git fast-import / fast-export", reframe: "The entire repo as a stream. Ideal for bulk indexing into an embedding store.", status: "concept" },
      { n: 4, title: "multi-pack-index + reachability bitmap", reframe: "Server-side scale tricks that make huge-monorepo queries cheap enough for agents.", status: "concept" },
      { n: 5, title: "sparse-checkout + --filter=blob:none", reframe: "Partial clones. The correct answer to 'clone to understand,' and barely advertised.", status: "concept" },
      { n: 6, title: "git bundle", reframe: "Repo subset as one file, offline-transferable. Ideal air-gapped agent handoff.", status: "concept" },
      { n: 7, title: "git replace / grafts", reframe: "Rewrite history for one viewer only. Underrated for 'show the agent a cleaned-up history' without touching truth.", status: "concept" },
      { n: 8, title: "git rerere", reframe: "Records how a conflict was resolved and replays it. Cached agent reasoning; extend it to LLM resolutions for a learning merge system.", status: "concept" },
      { n: 9, title: "git commit-tree / update-ref", reframe: "Build commits without a working tree at all. Fast, side-effect-free, ideal for programmatic writers.", status: "concept" },
      { n: 10, title: "git for-each-ref --format", reframe: "Templated structured output. Already JSON-ready; wrap it and you have a free API.", status: "concept" },
      { n: 11, title: "git diff -S pickaxe", reframe: "'Which commits introduced or removed this exact blob/string.' Free provenance lookup.", status: "concept" },
      { n: 12, title: "git log --follow + rename detection", reframe: "Cross-file identity tracking; the missing piece for semantic blame.", status: "concept" },
      { n: 13, title: "git fsck --connectivity-only", reframe: "Cheap integrity check; a health signal for sandboxes after untrusted execution.", status: "concept" },
    ],
  },
];

export const STATUS_META: Record<Status, { label: string; className: string; dot: string }> = {
  live: { label: "live", className: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300", dot: "bg-emerald-400" },
  partial: { label: "partial", className: "border-amber-400/40 bg-amber-400/10 text-amber-300", dot: "bg-amber-400" },
  roadmap: { label: "roadmap", className: "border-teal-400/30 bg-teal-400/10 text-teal-300", dot: "bg-teal-400" },
  concept: { label: "concept", className: "border-white/15 bg-white/5 text-slate-400", dot: "bg-slate-500" },
};
