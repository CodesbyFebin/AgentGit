/**
 * proof.json — the canonical evidence object.
 *
 * Every artifact an agent touches — a code change, a web archive (Chronicler),
 * a document (ClaudePrism), a tool run (CLI-Anything) — becomes a receipt,
 * and every receipt can be rendered as a proof.json. One shape, four sources,
 * all addressable by tree hash and externally anchorable.
 *
 *   proof.json :=
 *     schema          "agenticgit/proof.v1"
 *     source          "code" | "web" | "document" | "tool"
 *     commit          40-char hex (the change address)
 *     task_spec_hash  16-char XXH64
 *     model           e.g. "qwen3:8b"
 *     gate_verdict    { build, tests, lint, api_stable, size_ok,
 *                       test_not_weakened, bitmask, pass }
 *     code_hash       16-char XXH64
 *     output_hash     16-char XXH64
 *     merkle_leaf     16-char hex  — this receipt's leaf in the chain
 *     merkle_root     16-char hex  — the batch anchor (one value, N receipts)
 *     prev_leaf       16-char hex  — hash-chain link
 *     timestamp       ms (string, JSON-safe)
 *     anchoring       { local: {root, verified},
 *                       external: { rekor, opentimestamps, tee } }
 *
 * Anchoring is tiered and offline-first:
 *   - local   : git notes + the Merkle root. Always on. Works without network.
 *   - external: Rekor / OpenTimestamps / TEE. Optional, for stronger guarantees.
 *
 * This object is what gets written into OctoBase (the shared CRDT memory) so
 * multi-agent swarms read the same history; writes coordinate via AgenticGit
 * leases. The history itself is the evidence; verification is effectively free.
 */

export type EvidenceSource = "code" | "web" | "document" | "tool";

export const SOURCE_META: Record<
  EvidenceSource,
  { label: string; product: string; className: string }
> = {
  code: { label: "code", product: "code change", className: "text-emerald-300 border-emerald-400/40 bg-emerald-400/10" },
  web: { label: "web", product: "Chronicler archive", className: "text-amber-300 border-amber-400/40 bg-amber-400/10" },
  document: { label: "document", product: "ClaudePrism doc", className: "text-teal-300 border-teal-400/40 bg-teal-400/10" },
  tool: { label: "tool", product: "CLI-Anything run", className: "text-rose-300 border-rose-400/40 bg-rose-400/10" },
};

export interface GateVerdictDTO {
  build: boolean;
  tests: boolean;
  lint: boolean;
  api_stable: boolean;
  size_ok: boolean;
  test_not_weakened: boolean;
  bitmask: number;
  pass: boolean;
}

export type AnchorStatus = "anchored" | "optional" | "pending";

export interface ProofJSON {
  schema: "agenticgit/proof.v1";
  source: EvidenceSource;
  commit: string;
  task_spec_hash: string;
  model: string;
  gate_verdict: GateVerdictDTO;
  code_hash: string;
  output_hash: string;
  merkle_leaf: string;
  merkle_root: string;
  prev_leaf: string;
  timestamp: string;
  anchoring: {
    local: { root: string; verified: boolean; note: string };
    external: {
      rekor: { status: AnchorStatus; entryId?: string };
      opentimestamps: { status: AnchorStatus };
      tee: { status: AnchorStatus; attestation?: string };
    };
  };
}

/** Build the gate verdict DTO from a bitmask. */
export function gateVerdictFromBitmask(bitmask: number): GateVerdictDTO {
  const v = {
    build: (bitmask & (1 << 0)) !== 0,
    tests: (bitmask & (1 << 1)) !== 0,
    lint: (bitmask & (1 << 2)) !== 0,
    api_stable: (bitmask & (1 << 3)) !== 0,
    size_ok: (bitmask & (1 << 4)) !== 0,
    test_not_weakened: (bitmask & (1 << 5)) !== 0,
  };
  return { ...v, bitmask, pass: Object.values(v).every(Boolean) };
}
