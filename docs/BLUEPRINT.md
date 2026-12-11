# Master Blueprint  
## Sovereign Evidence OS  
**Task = Commit = Proof**

**Version**: 1.0 — Final Composition  
**Date**: 2026-11-28  
**Status**: Architecture locked for implementation  

---

## 1. Identity

**Name**: Sovereign Evidence OS (working titles: EvidenceOS / AgenForge / PrismBase)  
**Tagline**: Systems that prove what happened — and what agents did about it.  

A local-first, agent-native operating substrate where every human or agent action is recorded as a cryptographically verifiable commitment. Verification is effectively free. Data never leaves the user’s control unless they choose to sync.

### Core Equation
```
Intent → Lease → Action → Gate → Commit → Proof
```
Every unit of work produces a receipt that can be checked in microseconds without re-execution.

---

## 2. Design Principles

1. **Local-first, offline-capable** — Primary mode requires no network. Sync is optional and CRDT-based.
2. **Agent-native, not agent-added** — Bounded, structured verbs replace human UIs. Agents are first-class users of the data plane.
3. **Proof is free** — The work is expensive; verification of the resulting commitment is ~µs (SHA-256 + signature + Merkle).
4. **Tree hash is the identifier** — Defend against Git hash-chain malleability by anchoring and verifying the tree hash, not merely the commit hash.
5. **Evidence over logs** — Every archive, document, tool run, and code change carries provenance and is queryable.
6. **Capability-scoped** — Leases and short-lived credentials replace global tokens. Conflict is detected at claim time, not merge time.
7. **Composable upstreams** — Existing projects (OctoBase, Chronicler, ClaudePrism, CLI-Anything, Quark, AgenGit) remain intact. Integration is via adapters and a thin protocol layer.
8. **Industrial clarity** — High-contrast, safety-critical aesthetic (near-black, hazard yellow, alert red, pure white, mono type). The system is infrastructure, not decoration.

---

## 3. Layered Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Surfaces                             │
│  Desktop Shell  ·  ClaudePrism  ·  Chronicler  ·  Quark    │
│  Live Forge Dashboard (AgenGit UI)                          │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│                     Intent & Coordination                   │
│  AML-style intents  ·  Capability leases  ·  Agent runtime  │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│                      Proof & VCS Layer                      │
│                    AgenGit Protocol                         │
│  5 Verbs · git notes · Tree-hash anchoring · Merkle roots   │
│  External anchor (optional: Rekor / OTS / TEE)              │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│                     Memory & Data Plane                     │
│  OctoBase (CRDT + FTS + blobs)                              │
│  + Chronicler snapshots  +  CLI-Anything outputs            │
│  + Agent trajectories / receipts                            │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────┐
│                      Action Layer                           │
│  CLI-Anything harnesses (Blender, QGIS, Audacity, …)        │
│  Local inference (optional: vLLM / OpenVINO / Ollama)       │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. Component Responsibilities

| Component | Upstream Role | Ecosystem Role | Integration Point |
|-----------|---------------|----------------|-------------------|
| **AgenGit** | Agent-native Git protocol (5 verbs, leases, proofs) | **Proof & VCS substrate**. Every task becomes a verifiable commit. | `proof.json` + git notes ↔ OctoBase receipts |
| **OctoBase** | Offline CRDT collaborative DB | **Canonical memory**. Documents, archives, blobs, trajectories. | CRDT blocks + blob store for all evidence |
| **Chronicler** | Offline web browser / archiver | **Web memory ingestion**. Personal snapshot + full-text history. | Snapshots → OctoBase blobs + text index |
| **ClaudePrism** | Local scientific writing workspace | **Primary creation surface**. LaTeX/Python + agent skills. | Documents as OctoBase blocks; skills call harnesses |
| **CLI-Anything** | Agent harnesses for any software | **Action layer**. Agents operate external tools. | Outputs + receipts submitted via `ag submit` |
| **Quark** | Offline code/algorithm search | **Specialized retrieval surface**. | Queries unified FTS over OctoBase + archives |
| **AML (optional)** | Intent-declaration language | High-level intents compile to AgenGit verb sequences. | Intent → probe/context/lease/submit plan |

---

## 5. AgenGit as the Proof Substrate

### The 5 Verbs

| Verb | Purpose | Ecosystem Effect |
|------|---------|------------------|
| `ag probe` | ~2 KB manifest (languages, entrypoints, test cmd, risk map) | Agents understand a repo or OctoBase collection without full clone |
| `ag context` | Minimal ranked snippets + call-graph closure | Token-bounded context for skills and harnesses |
| `ag lease` | Exclusive write claim with TTL auto-GC | Conflict detection at claim time; multi-agent safety |
| `ag submit` | Run deterministic gates; emit `proof.json` via git notes; refuse dirty/empty | Work becomes a commitment; receipt written to OctoBase |
| `ag verify` | Check Merkle/git-notes proof without clone or re-execution | Any party confirms “this exact work happened” in ~µs |

### Proof Object (`proof.json`)

```json
{
  "commit_hash": "…",
  "tree_hash": "…",
  "task_spec_hash": "…",
  "model_id": "…",
  "agent_id": "…",
  "gate_verdict": {
    "build": true,
    "tests": true,
    "lint": true,
    "size": true,
    "policy": true
  },
  "merkle_leaf": "…",
  "timestamp": 0,
  "receipt_signature": "…"
}
```

- Tree hash is mandatory (defends malleability).
- Stored in `git notes` and mirrored as an OctoBase evidence blob.
- Optional external anchor of the Merkle root (Rekor v2, OpenTimestamps, TEE).

### Verification Cost Model

| Step | Approximate Cost |
|------|------------------|
| Re-hash content / tree | ~50 ns |
| Signature check | 1–3 µs |
| Merkle linkage | O(log N) |
| External anchor lookup | 1 query (optional) |
| **Total** | **~5 µs** |

Prover does the work. Verifier re-hashes. Ratio remains effectively 100/0.

---

## 6. Data Flows

### Ingestion
- Chronicler captures a page → blob + extracted text written to OctoBase → optional `ag submit` if the archive itself is treated as a task.
- CLI-Anything harness runs → artifacts + receipt emitted → `ag submit` anchors them.

### Creation
- Human or agent works in ClaudePrism → document is an OctoBase CRDT block → on explicit commit or skill completion, `ag lease` + `ag submit` produce the proof.

### Retrieval
- Quark-style or shell search queries OctoBase FTS + Chronicler indexes.
- Agents call `ag context` to receive only the ranked snippets required.

### Multi-agent
- Shared OctoBase instance (or CRDT sync).
- Writes coordinated exclusively through AgenGit leases.
- Every agent action produces an independent, verifiable receipt.

---

## 7. Agent Interaction Pattern

1. Receive intent (AML declaration, ClaudePrism skill, or direct verb).
2. `ag probe` / `ag context` → obtain bounded context from OctoBase / Chronicler.
3. `ag lease` on required paths (TTL).
4. Execute via CLI-Anything harness or ClaudePrism skill.
5. `ag submit` → gates run, `proof.json` written to git notes + OctoBase.
6. Any other agent or human can `ag verify` the result without re-running the work.

---

## 8. Offline & Sovereignty Model

- **Primary**: Fully offline. OctoBase SQLite + local git + local files.
- **Sync**: Optional OctoBase CRDT connectors (WebSocket / WebRTC / libp2p).
- **Anchoring**: Optional external (Rekor, OpenTimestamps, TEE). Absence of anchor keeps the system tamper-evident; presence makes it tamper-proof against external rewrite.
- **No mandatory cloud**. No telemetry. User controls export and deletion of all evidence.

---

## 9. Technical Stack (Recommended)

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Proof / VCS | AgenGit (Rust core + git notes) | Native speed, deterministic gates, existing design |
| Memory | OctoBase (Rust CRDT) | Already local-first, blob + FTS roadmap, multi-platform |
| Desktop shell | Tauri (or Electron) | Matches ClaudePrism; small binary, system webview |
| Writing surface | ClaudePrism (Tauri + TS) | Existing scientific workspace |
| Action harnesses | CLI-Anything (Python) | Large existing set of software wrappers |
| Local inference | vLLM / OpenVINO / Ollama (optional) | Pluggable behind skills |
| UI aesthetic | Near-black + hazard yellow + alert red + JetBrains Mono | Industrial protocol language already prototyped |

---

## 10. Implementation Roadmap

### Phase 0 — Foundation (current)
- Components extracted and analyzed.
- Architecture and this blueprint locked.

### Phase 1 — Proof Substrate
- Implement or package the 5 AgenGit verbs.
- Define and freeze `proof.json` schema.
- Write receipts to both git notes and OctoBase.
- Minimal `ag verify` that checks tree hash + notes.

### Phase 2 — Unified Shell
- Tauri shell hosting:
  - ClaudePrism pane
  - Chronicler / archive pane
  - Live Forge dashboard (leases, Merkle visualizer, task queue)
- Shared OctoBase volume.

### Phase 3 — Adapters
- Chronicler → OctoBase ingest.
- CLI-Anything outputs → `ag submit`.
- ClaudePrism documents as OctoBase blocks.
- MCP server exposing OctoBase + receipt log.

### Phase 4 — Intent Layer
- AML-style intent compiler that expands to verb sequences.
- Capability-scoped credentials tied to leases.

### Phase 5 — Hardening & Scale
- Optional external anchoring.
- Multi-device CRDT sync.
- Swarm coordination on a single memory plane.
- Exportable evidence packages (manifest + Merkle proofs).

---

## 11. Success Criteria

- An agent can complete a task (code change, document, tool run, archive) and produce a receipt verifiable in < 10 µs without re-execution.
- Two agents cannot write the same path concurrently (lease enforcement).
- The entire workflow functions with network disabled.
- Tree-hash verification defeats known Git commit malleability.
- All evidence remains queryable and exportable under user control.

---

## 12. Non-Goals (explicit)

- Replacing Git itself for human workflows.
- Mandatory blockchain or external network.
- Forking upstream projects into unmaintainable derivatives.
- Cloud-only operation.

---

## 13. Immediate Next Artifacts

1. Frozen `proof.json` schema + example receipts.
2. Minimal Rust or TypeScript implementation of `probe` / `lease` / `submit` / `verify` that writes to git notes + OctoBase.
3. Shell skeleton (Tauri) that mounts the Live Forge dashboard alongside ClaudePrism.
4. Adapter specification: Chronicler snapshot → OctoBase blob + text index.

---

**This blueprint is the composition contract.**  
Upstream components remain independent. The Sovereign Evidence OS is the thin protocol, shell, and adapter layer that makes Task = Commit = Proof the universal accounting unit for local-first agent work.

**End of Master Blueprint v1.0**
