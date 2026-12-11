/**
 * Server-side bridge between Prisma rows and the shared GitAgentic lib.
 *
 * The shared `src/lib/gitagentic.ts` is isomorphic (pure TS, no DOM), so the
 * server reuses the exact same XXH64 / encoding / Merkle code the browser
 * runs. This module is the source of truth: it persists receipts, rebuilds
 * the hash-chain, and recomputes the Merkle root on every read so a skeptic
 * can verify integrity without trusting the stored `leaf` column.
 */
import { db } from "@/lib/db";
import {
  Chain,
  gatesFromBitmask,
  makeReceipt,
  merkleProof,
  merkleRoot,
  newMerkleTree,
  receiptLeaf,
  toHex16,
  verifyProofIndexed,
  type Receipt as TSReceipt,
} from "@/lib/gitagentic";
import {
  gateVerdictFromBitmask,
  type EvidenceSource,
  type ProofJSON,
} from "@/lib/proof";

/** A Prisma Receipt row (loosely typed for ergonomics). */
type ReceiptRow = {
  id: number;
  source: string;
  taskSpec: string;
  code: string;
  output: string;
  model: string;
  timestamp: bigint;
  gateBitmask: number;
  commit: string;
  taskSpecHash: string;
  codeHash: string;
  outputHash: string;
  prevLeaf: string;
  leaf: string;
};

/** Convert a stored row back into a TS Receipt (bigints restored). */
export function rowToReceipt(row: ReceiptRow): TSReceipt {
  return {
    commit: row.commit,
    taskSpecHash: row.taskSpecHash,
    model: row.model,
    codeHash: row.codeHash,
    outputHash: row.outputHash,
    timestamp: row.timestamp,
    gates: gatesFromBitmask(row.gateBitmask),
    prevLeaf: BigInt("0x" + row.prevLeaf),
  };
}

/** Build a fresh TS Receipt from inputs + a known prevLeaf. */
export function buildReceipt(opts: {
  taskSpec: string;
  code: string;
  output: string;
  model?: string;
  timestamp: bigint;
  prevLeaf: bigint;
}): TSReceipt {
  const r = makeReceipt({
    taskSpec: opts.taskSpec,
    code: opts.code,
    output: opts.output,
    model: opts.model,
    timestamp: opts.timestamp,
  });
  r.prevLeaf = opts.prevLeaf;
  return r;
}

/** The serialized shape sent to the client (no bigints — JSON-safe). */
export interface ReceiptDTO {
  id: number;
  source: EvidenceSource;
  taskSpec: string;
  code: string;
  output: string;
  model: string;
  timestamp: string;
  gateBitmask: number;
  commit: string;
  taskSpecHash: string;
  codeHash: string;
  outputHash: string;
  prevLeafHex: string;
  leafHex: string;
  /** recomputed on read; must equal leafHex or the chain is corrupt */
  recomputedLeafHex: string;
  leafMatches: boolean;
}

export interface ChainDTO {
  receipts: ReceiptDTO[];
  rootHex: string;
  consistent: boolean;
  count: number;
}

/** Read the full chain from the DB, recompute every leaf, build the root. */
export async function getChain(): Promise<ChainDTO> {
  const rows = await db.receipt.findMany({ orderBy: { id: "asc" } });
  const receipts = rows.map(rowToReceipt);

  // Recompute leaves and verify the hash-chain + stored-leaf integrity.
  let prev = 0n;
  let consistent = true;
  const dtos: ReceiptDTO[] = receipts.map((r, i) => {
    const recomputed = receiptLeaf(r);
    const storedHex = rows[i].leaf;
    const recomputedHex = toHex16(recomputed);
    const leafMatches = storedHex === recomputedHex;
    const prevOk = r.prevLeaf === prev;
    if (!leafMatches || !prevOk) consistent = false;
    prev = recomputed;
    return {
      id: rows[i].id,
      source: (rows[i].source as EvidenceSource) ?? "code",
      taskSpec: rows[i].taskSpec,
      code: rows[i].code,
      output: rows[i].output,
      model: rows[i].model,
      timestamp: rows[i].timestamp.toString(),
      gateBitmask: rows[i].gateBitmask,
      commit: rows[i].commit,
      taskSpecHash: rows[i].taskSpecHash,
      codeHash: rows[i].codeHash,
      outputHash: rows[i].outputHash,
      prevLeafHex: toHex16(r.prevLeaf),
      leafHex: storedHex,
      recomputedLeafHex: recomputedHex,
      leafMatches,
    };
  });

  const leaves = receipts.map(receiptLeaf);
  const tree = newMerkleTree(leaves);
  const rootHex = toHex16(merkleRoot(tree));

  return { receipts: dtos, rootHex, consistent, count: dtos.length };
}

/** Append a receipt to the chain. Returns the new leaf + the receipt. */
export async function submitReceipt(opts: {
  taskSpec: string;
  code: string;
  output: string;
  model?: string;
  source?: EvidenceSource;
  /** Optional fixed timestamp (ms). Defaults to Date.now(). */
  timestamp?: bigint;
}): Promise<{ id: number; leafHex: string; receipt: TSReceipt }> {
  const last = await db.receipt.findFirst({ orderBy: { id: "desc" } });
  const prevLeaf = last ? BigInt("0x" + last.leaf) : 0n;
  const timestamp = opts.timestamp ?? BigInt(Date.now());
  const receipt = buildReceipt({
    taskSpec: opts.taskSpec,
    code: opts.code,
    output: opts.output,
    model: opts.model,
    timestamp,
    prevLeaf,
  });
  const leaf = receiptLeaf(receipt);
  const leafHex = toHex16(leaf);

  const row = await db.receipt.create({
    data: {
      source: opts.source ?? "code",
      taskSpec: opts.taskSpec,
      code: opts.code,
      output: opts.output,
      model: opts.model ?? "qwen3:8b",
      timestamp,
      commit: receipt.commit,
      taskSpecHash: receipt.taskSpecHash,
      codeHash: receipt.codeHash,
      outputHash: receipt.outputHash,
      prevLeaf: toHex16(prevLeaf),
      leaf: leafHex,
    },
  });
  return { id: row.id, leafHex, receipt };
}

/** Build the canonical proof.json for a receipt — the evidence object
 * written into OctoBase. Anchoring is tiered: local root always on
 * (offline-first), external anchors (Rekor / OpenTimestamps / TEE) optional. */
export async function getProof(leafHex: string): Promise<{
  ok: boolean;
  proof?: ProofJSON;
  verified?: boolean;
}> {
  const rows = await db.receipt.findMany({ orderBy: { id: "asc" } });
  const idx = rows.findIndex((r) => r.leaf === leafHex);
  if (idx < 0) return { ok: false };
  const row = rows[idx];
  const receipts = rows.map(rowToReceipt);
  const leaves = receipts.map(receiptLeaf);
  const tree = newMerkleTree(leaves);
  const root = merkleRoot(tree);
  const proof = merkleProof(tree, idx);
  const verifies = verifyProofIndexed(leaves[idx], idx, proof, root);
  const r = receipts[idx];
  const proofJson: ProofJSON = {
    schema: "agenticgit/proof.v1",
    source: (row.source as EvidenceSource) ?? "code",
    commit: row.commit,
    task_spec_hash: row.taskSpecHash,
    model: row.model,
    gate_verdict: gateVerdictFromBitmask(row.gateBitmask),
    code_hash: row.codeHash,
    output_hash: row.outputHash,
    merkle_leaf: row.leaf,
    merkle_root: toHex16(root),
    prev_leaf: toHex16(r.prevLeaf),
    timestamp: row.timestamp.toString(),
    anchoring: {
      local: {
        root: toHex16(root),
        verified: verifies,
        note: "git notes + local Merkle root — works without network",
      },
      external: {
        rekor: { status: "optional" },
        opentimestamps: { status: "optional" },
        tee: { status: "optional" },
      },
    },
  };
  return { ok: true, proof: proofJson, verified: verifies };
}

/** Verify a leaf against the current root (server-side proof check). */
export async function verifyLeaf(leafHex: string): Promise<{
  found: boolean;
  index?: number;
  verifies?: boolean;
  proofHex?: string[];
  rootHex?: string;
}> {
  const { receipts } = await getChain();
  const idx = receipts.findIndex((r) => r.leafHex === leafHex);
  if (idx < 0) return { found: false };

  const rows = await db.receipt.findMany({ orderBy: { id: "asc" } });
  const leaves = rows.map((r) => BigInt("0x" + r.leaf));
  const tree = newMerkleTree(leaves);
  const root = merkleRoot(tree);
  const proof = merkleProof(tree, idx);
  const verifies = verifyProofIndexed(leaves[idx], idx, proof, root);
  return {
    found: true,
    index: idx,
    verifies,
    proofHex: proof.map(toHex16),
    rootHex: toHex16(root),
  };
}

/** Wipe the chain (demo reset). */
export async function resetChain(): Promise<{ deleted: number }> {
  const r = await db.receipt.deleteMany({});
  return { deleted: r.count ?? 0 };
}

/** Seed the demo receipts (auth / payments / search / telemetry).
 *
 * Uses the SAME deterministic timestamps as the Rust `demo` and Nim CLI
 * (1700000000000 + i), so the seeded chain's Merkle root is byte-identical
 * to the native binaries: 1dbe3ed77068eacf.
 */
export async function seedDemo(): Promise<{ seeded: number }> {
  await resetChain();
  const labels = ["auth", "payments", "search", "telemetry"];
  let n = 0;
  for (let i = 0; i < labels.length; i++) {
    const label = labels[i];
    await submitReceipt({
      taskSpec: `# task ${i}\nrefactor ${label}\n`,
      code: `// ${label} v${i}\n`,
      output: `${label} ok`,
      timestamp: 1_700_000_000_000n + BigInt(i),
    });
    n++;
  }
  return { seeded: n };
}
