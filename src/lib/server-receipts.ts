/**
 * Server-side bridge between Prisma rows and the shared GitAgentic lib.
 *
 * The shared `src/lib/gitagentic.ts` is isomorphic (pure TS, no DOM), so the
 * server reuses the exact same XXH64 / encoding / Merkle code the browser
 * runs. This module is the source of truth: it persists receipts, rebuilds
 * the hash-chain, and recomputes the Merkle root on every read so a skeptic
 * can verify integrity without trusting the stored `leaf` column.
 */
import type { Prisma } from "@prisma/client";
import { signLeaf } from "@/lib/auth";
import { db } from "@/lib/db";
import { keyFingerprint, signingKeyFor, v2Body, v2LeafHex, signV2, verifyV2Signature } from "@/lib/signing";
import {
  gateBitmask,
  type GateVerdict,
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
  return buildReceipt({
    taskSpec: row.taskSpec,
    code: row.code,
    output: row.output,
    model: row.model,
    timestamp: row.timestamp,
    gates: gatesFromBitmask(row.gateBitmask),
    prevLeaf: /^[0-9a-f]{16}$/.test(row.prevLeaf) ? BigInt("0x" + row.prevLeaf) : -1n,
  });
}

function storedEvidenceMatches(row: ReceiptRow, receipt: TSReceipt, leaf: string): boolean {
  return row.leaf === leaf && row.commit === receipt.commit && row.taskSpecHash === receipt.taskSpecHash
    && row.codeHash === receipt.codeHash && row.outputHash === receipt.outputHash
    && row.gateBitmask === gateBitmask(receipt.gates) && /^[0-9a-f]{16}$/.test(row.prevLeaf);
}

/** Build a fresh TS Receipt from inputs + a known prevLeaf. */
export function buildReceipt(opts: {
  taskSpec: string;
  code: string;
  output: string;
  model?: string;
  timestamp: bigint;
  prevLeaf: bigint;
  gates?: GateVerdict;
}): TSReceipt {
  const r = makeReceipt({
    taskSpec: opts.taskSpec,
    code: opts.code,
    output: opts.output,
    model: opts.model,
    timestamp: opts.timestamp,
    gates: opts.gates,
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
export async function getChain(chainKey: string): Promise<ChainDTO> {
  const rows = await db.receipt.findMany({ where: { chainKey }, orderBy: { id: "asc" } });
  const receipts = rows.map(rowToReceipt);

  // Recompute leaves and verify the hash-chain + stored-leaf integrity.
  let prev = 0n;
  let consistent = true;
  const leaves = receipts.map(receiptLeaf);
  const dtos: ReceiptDTO[] = receipts.map((r, i) => {
    const recomputed = leaves[i];
    const storedHex = rows[i].leaf;
    const recomputedHex = toHex16(recomputed);
    const leafMatches = storedEvidenceMatches(rows[i], r, recomputedHex);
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
      prevLeafHex: rows[i].prevLeaf,
      leafHex: storedHex,
      recomputedLeafHex: recomputedHex,
      leafMatches,
    };
  });

  const tree = newMerkleTree(leaves);
  const rootHex = toHex16(merkleRoot(tree));

  return { receipts: dtos, rootHex, consistent, count: dtos.length };
}

/** Append a receipt to the chain. Returns the new leaf + the receipt. */
export async function submitReceipt(opts: {
  chainKey: string;
  taskId?: number;
  agentId?: string;
  gates?: GateVerdict;
  taskSpec: string;
  code: string;
  output: string;
  model?: string;
  source?: EvidenceSource;
  /** Signed evidence bound into the v2 body. */
  fence?: number | null;
  gateRunId?: string | null;
  policyDigest?: string | null;
  /** Optional fixed timestamp (ms). Defaults to Date.now(). */
  timestamp?: bigint;
}, tx?: Prisma.TransactionClient): Promise<{ id: number; leafHex: string; receipt: TSReceipt; signature: string | null }> {
  if (!tx) return db.$transaction((transaction) => submitReceipt(opts, transaction));
  const last = await tx.receipt.findFirst({ where: { chainKey: opts.chainKey }, orderBy: { id: "desc" } });
  const prevLeaf = last ? BigInt("0x" + last.leaf) : 0n;
  const timestamp = opts.timestamp ?? BigInt(Date.now());
  const receipt = buildReceipt({
    taskSpec: opts.taskSpec,
    code: opts.code,
    output: opts.output,
    model: opts.model,
    timestamp,
    prevLeaf,
    gates: opts.gates,
  });
  const leaf = receiptLeaf(receipt);
  const leafHex = toHex16(leaf);

  const signature = opts.chainKey.startsWith("demo:") ? null : signLeaf(leafHex);

  // v2: SHA-256 leaf chained to the previous v2 leaf, signed with the
  // account's Ed25519 key. The v1 fields above are untouched, so historical
  // receipts and every existing verifier keep working.
  let v2: { sha256Leaf: string; prevSha256: string | null; ed25519Sig: string; signerKeyId: string } | null = null;
  if (!opts.chainKey.startsWith("demo:")) {
    const signer = await signingKeyFor(tx, opts.chainKey);
    const previous = await tx.receipt.findFirst({
      where: { chainKey: opts.chainKey, sha256Leaf: { not: null } },
      orderBy: { id: "desc" },
      select: { sha256Leaf: true },
    });
    const body = v2Body({
      chain: opts.chainKey,
      commit: receipt.commit,
      task_spec_hash: receipt.taskSpecHash,
      code_hash: receipt.codeHash,
      output_hash: receipt.outputHash,
      model: receipt.model,
      timestamp: timestamp.toString(),
      gate_bitmask: gateBitmask(receipt.gates),
      prev_sha256: previous?.sha256Leaf ?? null,
      fence: opts.fence ?? null,
      gate_run_id: opts.gateRunId ?? null,
      policy_digest: opts.policyDigest ?? null,
    });
    v2 = {
      sha256Leaf: v2LeafHex(body),
      prevSha256: body.prev_sha256,
      ed25519Sig: signV2(body, signer.privateKeyPem),
      signerKeyId: signer.id,
    };
  }

  const row = await tx.receipt.create({
    data: {
      chainKey: opts.chainKey,
      version: v2 ? 2 : 1,
      ...(v2 ?? {}),
      fence: opts.fence ?? null,
      gateRunId: opts.gateRunId ?? null,
      policyDigest: opts.policyDigest ?? null,
      taskId: opts.taskId,
      agentId: opts.agentId,
      gateBitmask: gateBitmask(receipt.gates),
      signature,
      source: opts.source ?? "code",
      taskSpec: opts.taskSpec,
      code: opts.code,
      output: opts.output,
      model: receipt.model,
      timestamp,
      commit: receipt.commit,
      taskSpecHash: receipt.taskSpecHash,
      codeHash: receipt.codeHash,
      outputHash: receipt.outputHash,
      prevLeaf: toHex16(prevLeaf),
      leaf: leafHex,
    },
  });
  return { id: row.id, leafHex, receipt, signature };
}

/** Verify a receipt's v2 body: recomputed SHA-256 leaf, chain link, Ed25519 signature. */
export async function verifyReceiptV2(row: {
  id: number;
  chainKey: string | null;
  commit: string;
  taskSpecHash: string;
  codeHash: string;
  outputHash: string;
  model: string;
  timestamp: bigint;
  gateBitmask: number;
  version: number;
  sha256Leaf: string | null;
  prevSha256: string | null;
  ed25519Sig: string | null;
  signerKeyId: string | null;
  fence?: number | null;
  gateRunId?: string | null;
  policyDigest?: string | null;
}): Promise<{ version: number; present: boolean; leafMatches: boolean; chainLinked: boolean; signatureValid: boolean; verified: boolean; reasons: string[]; signer?: { keyId: string; fingerprint: string; ownerMatches: boolean; revoked: boolean }; body?: unknown; signature?: string | null }> {
  if (row.version < 2 || !row.sha256Leaf) {
    return { version: 1, present: false, leafMatches: false, chainLinked: false, signatureValid: false, verified: false, reasons: ["v2_absent"] };
  }
  const reasons: string[] = [];
  const body = v2Body({
    chain: row.chainKey ?? "",
    commit: row.commit,
    task_spec_hash: row.taskSpecHash,
    code_hash: row.codeHash,
    output_hash: row.outputHash,
    model: row.model,
    timestamp: row.timestamp.toString(),
    gate_bitmask: row.gateBitmask,
    prev_sha256: row.prevSha256,
    fence: row.fence ?? null,
    gate_run_id: row.gateRunId ?? null,
    policy_digest: row.policyDigest ?? null,
  });
  const leafMatches = v2LeafHex(body) === row.sha256Leaf;
  if (!leafMatches) reasons.push("sha256_leaf_mismatch");

  const previous = await db.receipt.findFirst({
    where: { chainKey: row.chainKey ?? undefined, sha256Leaf: { not: null }, id: { lt: row.id } },
    orderBy: { id: "desc" },
    select: { sha256Leaf: true },
  });
  const chainLinked = (previous?.sha256Leaf ?? null) === row.prevSha256;
  if (!chainLinked) reasons.push("v2_chain_broken");

  const signer = row.signerKeyId ? await db.signingKey.findUnique({ where: { id: row.signerKeyId } }) : null;
  // Trust: the signing key must belong to the chain's own account (a key
  // substituted from another account never counts), and a revoked key's
  // signatures stop verifying.
  const ownerMatches = Boolean(signer && row.chainKey && signer.ownerId === row.chainKey);
  if (signer && !ownerMatches) reasons.push("signer_not_trusted");
  const revoked = Boolean(signer?.revokedAt);
  if (revoked) reasons.push("signer_revoked");
  const signatureValid = Boolean(
    signer && ownerMatches && !revoked && row.ed25519Sig && verifyV2Signature(body, row.ed25519Sig, signer.publicKeyPem)
  );
  if (signer && ownerMatches && !revoked && !signatureValid) reasons.push("ed25519_signature_invalid");

  return {
    version: 2,
    present: true,
    leafMatches,
    chainLinked,
    signatureValid,
    verified: leafMatches && chainLinked && signatureValid,
    reasons,
    signer: signer
      ? { keyId: signer.id, fingerprint: keyFingerprint(signer.publicKeyPem), ownerMatches, revoked }
      : undefined,
    body,
    signature: row.ed25519Sig,
  };
}

/** Build the canonical proof.json for a receipt — the evidence object
 * written into OctoBase. Anchoring is tiered: local root always on
 * (offline-first), external anchors (Rekor / OpenTimestamps / TEE) optional. */
export async function getProof(chainKey: string, leafHex: string): Promise<{
  ok: boolean;
  proof?: ProofJSON;
  verified?: boolean;
}> {
  const rows = await db.receipt.findMany({ where: { chainKey }, orderBy: { id: "asc" } });
  const idx = rows.findIndex((r) => r.leaf === leafHex);
  if (idx < 0) return { ok: false };
  const row = rows[idx];
  const receipts = rows.map(rowToReceipt);
  const leaves = receipts.map(receiptLeaf);
  const tree = newMerkleTree(leaves);
  const root = merkleRoot(tree);
  const proof = merkleProof(tree, idx);
  const validChain = rows.every((entry, i) =>
    storedEvidenceMatches(entry, receipts[i], toHex16(leaves[i])) && receipts[i].prevLeaf === (leaves[i - 1] ?? 0n)
  );
  const verifies = validChain && verifyProofIndexed(leaves[idx], idx, proof, root);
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
export async function verifyLeaf(chainKey: string, leafHex: string): Promise<{
  found: boolean;
  index?: number;
  verifies?: boolean;
  proofHex?: string[];
  rootHex?: string;
}> {
  const { receipts, consistent } = await getChain(chainKey);
  const idx = receipts.findIndex((r) => r.leafHex === leafHex);
  if (idx < 0) return { found: false };

  const leaves = receipts.map((r) => BigInt("0x" + r.recomputedLeafHex));
  const tree = newMerkleTree(leaves);
  const root = merkleRoot(tree);
  const proof = merkleProof(tree, idx);
  const verifies = consistent && verifyProofIndexed(leaves[idx], idx, proof, root);
  return {
    found: true,
    index: idx,
    verifies,
    proofHex: proof.map(toHex16),
    rootHex: toHex16(root),
  };
}

/** Wipe the chain (demo reset). */
export async function resetDemo(ownerId: string, tx: Prisma.TransactionClient = db): Promise<{ deleted: number }> {
  const r = await tx.receipt.deleteMany({ where: { chainKey: `demo:${ownerId}` } });
  return { deleted: r.count ?? 0 };
}

/** Seed the demo receipts (auth / payments / search / telemetry).
 *
 * Uses the SAME deterministic timestamps as the Rust `demo` and Nim CLI
 * (1700000000000 + i), so the seeded chain's Merkle root is byte-identical
 * to the native binaries: 1dbe3ed77068eacf.
 */
export async function seedDemo(ownerId: string): Promise<{ seeded: number }> {
  return db.$transaction(async (tx) => {
    await resetDemo(ownerId, tx);
    const labels = ["auth", "payments", "search", "telemetry"];
    for (const [i, label] of labels.entries()) {
      await submitReceipt({
        chainKey: `demo:${ownerId}`,
        taskSpec: `# task ${i}\nrefactor ${label}\n`,
        code: `// ${label} v${i}\n`,
        output: `${label} ok`,
        timestamp: 1_700_000_000_000n + BigInt(i),
      }, tx);
    }
    return { seeded: labels.length };
  });
}
