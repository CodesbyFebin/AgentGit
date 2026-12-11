/**
 * gitagentic — git for agents. Task = commit, commit = proof.
 *
 * TypeScript mirror of the Rust crate + Nim module. The canonical
 * binary encoding of a receipt is identical across all three languages,
 * so a receipt hashed in the browser matches one hashed by `gitagentic`
 * on the command line byte-for-byte.
 *
 * Canonical receipt encoding:
 *
 *   leaf_input :=
 *     u32_le(len(commit))         || commit_bytes
 *     u32_le(len(task_spec_hash)) || task_spec_hash_bytes
 *     u32_le(len(model))          || model_bytes
 *     u32_le(len(code_hash))      || code_hash_bytes
 *     u32_le(len(output_hash))    || output_hash_bytes
 *     u64_le(timestamp)
 *     u8   (gate_bitmask)
 *     u64_le(prev_leaf)
 *   leaf := XXH64(leaf_input, seed = 0)
 *
 * gate_bitmask: bit0 build · bit1 tests_pass · bit2 lint_clean ·
 * bit3 api_stable · bit4 size_ok · bit5 test_not_weakened.
 */

import { xxh64, xxh64Hex, toHex16, toHex40, xxh64String } from "./xxhash64";

const GENESIS_PREV_LEAF = 0n;

export interface GateVerdict {
  build: boolean;
  testsPass: boolean;
  lintClean: boolean;
  apiStable: boolean;
  sizeOk: boolean;
  testNotWeakened: boolean;
}

export function passAllGates(): GateVerdict {
  return {
    build: true,
    testsPass: true,
    lintClean: true,
    apiStable: true,
    sizeOk: true,
    testNotWeakened: true,
  };
}

export function gatesPassed(g: GateVerdict): boolean {
  return (
    g.build &&
    g.testsPass &&
    g.lintClean &&
    g.apiStable &&
    g.sizeOk &&
    g.testNotWeakened
  );
}

export function gateBitmask(g: GateVerdict): number {
  let m = 0;
  if (g.build) m |= 1 << 0;
  if (g.testsPass) m |= 1 << 1;
  if (g.lintClean) m |= 1 << 2;
  if (g.apiStable) m |= 1 << 3;
  if (g.sizeOk) m |= 1 << 4;
  if (g.testNotWeakened) m |= 1 << 5;
  return m;
}

/** Reconstruct a GateVerdict from a bitmask (inverse of gateBitmask). */
export function gatesFromBitmask(m: number): GateVerdict {
  return {
    build: (m & (1 << 0)) !== 0,
    testsPass: (m & (1 << 1)) !== 0,
    lintClean: (m & (1 << 2)) !== 0,
    apiStable: (m & (1 << 3)) !== 0,
    sizeOk: (m & (1 << 4)) !== 0,
    testNotWeakened: (m & (1 << 5)) !== 0,
  };
}

export interface Receipt {
  commit: string;
  taskSpecHash: string;
  model: string;
  codeHash: string;
  outputHash: string;
  timestamp: bigint;
  gates: GateVerdict;
  prevLeaf: bigint;
}

/** Build a Receipt from a task spec + code + output (deterministic stand-ins). */
export function makeReceipt(opts: {
  taskSpec: string;
  code: string;
  output: string;
  model?: string;
  timestamp?: bigint;
  gates?: GateVerdict;
}): Receipt {
  const codeHash = xxh64Hex(opts.code);
  return {
    commit: toHex40(BigInt("0x" + codeHash)),
    taskSpecHash: xxh64Hex(opts.taskSpec),
    model: opts.model ?? "qwen3:8b",
    codeHash,
    outputHash: xxh64Hex(opts.output),
    timestamp: opts.timestamp ?? 0n,
    gates: opts.gates ?? passAllGates(),
    prevLeaf: GENESIS_PREV_LEAF,
  };
}

class ByteWriter {
  private buf: number[] = [];
  pushBytes(bytes: Uint8Array | number[]) {
    for (const b of bytes) this.buf.push(b & 0xff);
  }
  pushU8(v: number) {
    this.buf.push(v & 0xff);
  }
  pushU32Le(v: number) {
    this.buf.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  }
  pushU64Le(v: bigint) {
    let x = v & 0xFFFFFFFFFFFFFFFFn;
    for (let i = 0; i < 8; i++) {
      this.buf.push(Number(x & 0xffn));
      x >>= 8n;
    }
  }
  pushLpStr(s: string) {
    const bytes = new TextEncoder().encode(s);
    this.pushU32Le(bytes.length);
    this.pushBytes(bytes);
  }
  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

/** Canonical byte encoding of a receipt (see module docs). */
export function encodeReceipt(r: Receipt): Uint8Array {
  const w = new ByteWriter();
  w.pushLpStr(r.commit);
  w.pushLpStr(r.taskSpecHash);
  w.pushLpStr(r.model);
  w.pushLpStr(r.codeHash);
  w.pushLpStr(r.outputHash);
  w.pushU64Le(r.timestamp);
  w.pushU8(gateBitmask(r.gates));
  w.pushU64Le(r.prevLeaf);
  return w.toUint8Array();
}

/** Merkle leaf for a receipt: XXH64 of its canonical encoding. */
export function receiptLeaf(r: Receipt): bigint {
  return xxh64(encodeReceipt(r), 0n);
}

/** Leaf as 16-char lowercase hex. */
export function receiptLeafHex(r: Receipt): string {
  return toHex16(receiptLeaf(r));
}

/** parent = XXH64(left_le || right_le, 0). */
export function merkleParent(left: bigint, right: bigint): bigint {
  const w = new ByteWriter();
  w.pushU64Le(left);
  w.pushU64Le(right);
  return xxh64(w.toUint8Array(), 0n);
}

function parentLevel(level: bigint[]): bigint[] {
  const next: bigint[] = [];
  for (let i = 0; i < level.length; i += 2) {
    const left = level[i];
    const right = i + 1 < level.length ? level[i + 1] : left; // duplicate last if odd
    next.push(merkleParent(left, right));
  }
  return next;
}

export interface MerkleTree {
  levels: bigint[][];
}

export function newMerkleTree(leaves: bigint[]): MerkleTree {
  if (leaves.length === 0) return { levels: [[]] };
  const levels: bigint[][] = [[...leaves]];
  while (levels[levels.length - 1].length > 1) {
    levels.push(parentLevel(levels[levels.length - 1]));
  }
  return { levels };
}

export function merkleRoot(t: MerkleTree): bigint {
  const top = t.levels[t.levels.length - 1];
  return top && top.length ? top[0] : 0n;
}

export function merkleRootHex(t: MerkleTree): string {
  return toHex16(merkleRoot(t));
}

export function leafCount(t: MerkleTree): number {
  return t.levels[0]?.length ?? 0;
}

/** Sibling hashes from bottom up. */
export function merkleProof(t: MerkleTree, index: number): bigint[] {
  if (!t.levels.length || !t.levels[0].length) return [];
  const siblings: bigint[] = [];
  let idx = index;
  for (let level = 0; level < t.levels.length - 1; level++) {
    const cur = t.levels[level];
    const sibIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
    const sib = sibIdx < cur.length ? cur[sibIdx] : cur[cur.length - 1];
    siblings.push(sib);
    idx = Math.floor(idx / 2);
  }
  return siblings;
}

/** Verify a proof knowing the leaf's index. */
export function verifyProofIndexed(
  leaf: bigint,
  index: number,
  proof: bigint[],
  root: bigint
): boolean {
  let acc = leaf;
  let idx = index;
  for (const sib of proof) {
    if (idx % 2 === 0) acc = merkleParent(acc, sib);
    else acc = merkleParent(sib, acc);
    idx = Math.floor(idx / 2);
  }
  return acc === root;
}

/** A hash-chained sequence of receipts. */
export class Chain {
  receipts: Receipt[] = [];

  push(r: Receipt): bigint {
    r.prevLeaf =
      this.receipts.length > 0
        ? receiptLeaf(this.receipts[this.receipts.length - 1])
        : GENESIS_PREV_LEAF;
    const leaf = receiptLeaf(r);
    this.receipts.push(r);
    return leaf;
  }

  root(): bigint {
    return merkleRoot(newMerkleTree(this.receipts.map(receiptLeaf)));
  }

  rootHex(): string {
    return toHex16(this.root());
  }

  /** Internal consistency: every prevLeaf matches the preceding leaf. */
  verify(): boolean {
    let prev = GENESIS_PREV_LEAF;
    for (const r of this.receipts) {
      if (r.prevLeaf !== prev) return false;
      prev = receiptLeaf(r);
    }
    return true;
  }
}

// Re-export the raw hashing primitives for the UI.
export { xxh64, xxh64Hex, xxh64String, toHex16, toHex40 };
