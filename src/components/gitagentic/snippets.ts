// Source excerpts shown in the code viewer. These are the real
// implementations (abridged to the essential core) from
// gitagentic/rust, gitagentic/nim, and src/lib.

export const rustCore = `// gitagentic/rust/src/xxhash64.rs  (pure std, zero deps)
const PRIME64_1: u64 = 0x9E37_79B1_85EB_CA87;
const PRIME64_2: u64 = 0xC2B2_AE3D_27D4_EB4F;
const PRIME64_3: u64 = 0x1656_67B1_9E37_79F9;
const PRIME64_4: u64 = 0x85EB_CA77_C2B2_AE63;
const PRIME64_5: u64 = 0x27D4_EB2F_1656_67C5;

#[inline]
fn round(acc: u64, input: u64) -> u64 {
    let acc = acc.wrapping_add(input.wrapping_mul(PRIME64_2));
    rotl64(acc, 31).wrapping_mul(PRIME64_1)
}

pub fn xxh64(input: &[u8], seed: u64) -> u64 {
    let len = input.len();
    let mut p = 0;
    let h = if len >= 32 {
        let (mut v1, mut v2, mut v3, mut v4) = (
            seed.wrapping_add(PRIME64_1).wrapping_add(PRIME64_2),
            seed.wrapping_add(PRIME64_2),
            seed,
            seed.wrapping_sub(PRIME64_1),
        );
        while p + 32 <= len {
            v1 = round(v1, read_u64_le(input, p));
            v2 = round(v2, read_u64_le(input, p + 8));
            v3 = round(v3, read_u64_le(input, p + 16));
            v4 = round(v4, read_u64_le(input, p + 24));
            p += 32;
        }
        merge_rounds(rotl64(v1,1) + rotl64(v2,7) + rotl64(v3,12) + rotl64(v4,18),
                     v1, v2, v3, v4)
    } else { seed.wrapping_add(PRIME64_5) };
    tail_and_avalanche(h.wrapping_add(len as u64), input, p, len)
}`;

export const rustReceipt = `// gitagentic/rust/src/receipt.rs  (canonical encoding, shared spec)
pub struct Receipt {
    pub commit: String,
    pub task_spec_hash: String,
    pub model: String,
    pub code_hash: String,
    pub output_hash: String,
    pub timestamp: u64,
    pub gates: GateVerdict,
    pub prev_leaf: u64,          // hash-chain link
}

impl Receipt {
    pub fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(128);
        write_lp_str(&mut out, &self.commit);
        write_lp_str(&mut out, &self.task_spec_hash);
        write_lp_str(&mut out, &self.model);
        write_lp_str(&mut out, &self.code_hash);
        write_lp_str(&mut out, &self.output_hash);
        out.extend_from_slice(&self.timestamp.to_le_bytes());
        out.push(self.gates.bitmask());
        out.extend_from_slice(&self.prev_leaf.to_le_bytes());
        out
    }
    pub fn leaf(&self) -> u64 { xxh64(&self.encode(), 0) }
}`;

export const nimCore = `# gitagentic/nim/xxhash64.nim  (pure Nim, zero deps)
const
  Prime64_1: uint64 = 0x9E3779B185EBCA87'u64
  Prime64_2: uint64 = 0xC2B2AE3D27D4EB4F'u64
  Prime64_3: uint64 = 0x165667B19E3779F9'u64
  Prime64_4: uint64 = 0x85EBCA77C2B2AE63'u64
  Prime64_5: uint64 = 0x27D4EB2F165667C5'u64

proc round(acc, input: uint64): uint64 {.inline.} =
  let acc = acc +% input *% Prime64_2
  rotl64(acc, 31) *% Prime64_1

proc xxh64*(input: openArray[byte], seed: uint64 = 0): uint64 =
  let n = input.len
  var p = 0
  var h: uint64
  if n >= 32:
    var v1 = seed +% Prime64_1 +% Prime64_2
    var v2 = seed +% Prime64_2
    var v3 = seed
    var v4 = seed -% Prime64_1
    while p + 32 <= n:
      v1 = round(v1, readU64Le(input, p))
      v2 = round(v2, readU64Le(input, p + 8))
      v3 = round(v3, readU64Le(input, p + 16))
      v4 = round(v4, readU64Le(input, p + 24))
      p += 32
    h = mergeRound(mergeRound(mergeRound(mergeRound(
        rotl64(v1,1) +% rotl64(v2,7) +% rotl64(v3,12) +% rotl64(v4,18),
        v1), v2), v3), v4)
  else: h = seed +% Prime64_5
  h = h +% uint64(n)
  # ...tail + avalanche (identical to Rust)
  h`;

export const nimReceipt = `# gitagentic/nim/gitagentic.nim  (canonical encoding, shared spec)
type Receipt* = object
  commit*: string
  taskSpecHash*: string
  model*: string
  codeHash*: string
  outputHash*: string
  timestamp*: uint64
  gates*: GateVerdict
  prevLeaf*: uint64

proc encode*(r: Receipt): seq[byte] =
  result = newSeqOfCap[byte](128)
  result.writeLpStr(r.commit)
  result.writeLpStr(r.taskSpecHash)
  result.writeLpStr(r.model)
  result.writeLpStr(r.codeHash)
  result.writeLpStr(r.outputHash)
  result.writeU64Le(r.timestamp)
  result.add(r.gates.bitmask())
  result.writeU64Le(r.prevLeaf)

proc leaf*(r: Receipt): uint64 = xxh64(r.encode(), 0)`;

export const tsCore = `// src/lib/xxhash64.ts  (pure TS, zero deps, BigInt for 64-bit)
const PRIME64_1 = 0x9E3779B185EBCA87n;
const PRIME64_2 = 0xC2B2AE3D27D4EB4Fn;
const PRIME64_3 = 0x165667B19E3779F9n;
const PRIME64_4 = 0x85EBCA77C2B2AE63n;
const PRIME64_5 = 0x27D4EB2F165667C5n;
const MASK = 0xFFFFFFFFFFFFFFFFn;

const add = (a: bigint, b: bigint) => (a + b) & MASK;
const mul = (a: bigint, b: bigint) => (a * b) & MASK;
const sub = (a: bigint, b: bigint) => (a - b) & MASK; // two's complement

function round(acc: bigint, input: bigint): bigint {
  return mul(rotl64(add(acc, mul(input, PRIME64_2)), 31n), PRIME64_1);
}

export function xxh64(input: Uint8Array, seed = 0n): bigint {
  const len = input.length;
  let p = 0;
  let h: bigint;
  if (len >= 32) {
    let v1 = add(add(seed, PRIME64_1), PRIME64_2);
    let v2 = add(seed, PRIME64_2);
    let v3 = seed;
    let v4 = sub(seed, PRIME64_1);
    while (p + 32 <= len) {
      v1 = round(v1, readU64Le(input, p));
      v2 = round(v2, readU64Le(input, p + 8));
      v3 = round(v3, readU64Le(input, p + 16));
      v4 = round(v4, readU64Le(input, p + 24));
      p += 32;
    }
    h = mergeRound(mergeRound(mergeRound(mergeRound(
      add(add(add(rotl64(v1,1n),rotl64(v2,7n)),rotl64(v3,12n)),rotl64(v4,18n)),
      v1), v2), v3), v4);
  } else h = add(seed, PRIME64_5);
  h = add(h, BigInt(len));
  // ...tail + avalanche (identical to Rust + Nim)
  return h & MASK;
}`;

export const cliSession = `$ # AgenticGit CLI (Rust)
$ agit demo
== agit demo — AgenticGit (Rust) ==
XXH64 parity probes (seed = 0):
  xxh64(            "") = ef46db3751d8e999
  xxh64(   "agenticgit") = 345ff17fa6eb421b
  xxh64("a task is a commit; every commit is provably correct") = e1e9280915ab85cc
  xxh64("less code, more work") = a15c9490b616b28d
hash-chained receipts (4):
  [0] leaf=602c1c6476e355c3 prev=0000000000000000 gates=63
  [1] leaf=...              prev=602c1c6476e355c3 gates=63
  [2] leaf=...              prev=<leaf1>           gates=63
  [3] leaf=...              prev=<leaf2>           gates=63
chain consistent: true
merkle root    : 1dbe3ed77068eacf
all proofs verify: true
anchor: 1dbe3ed77068eacf  # one value, 4 commits

$ # the 5 verbs
$ agit probe .
$ agit context tasks/fix-auth.md 1000
$ agit journal
$ agit receipt "fn main(){}" "fix" "qwen3:8b"
$ agit verify <leaf> <root>

$ # Nim build — identical root
$ nim c -r gitagentic_cli.nim demo
merkle root    : 1dbe3ed77068eacf   # identical to Rust

$ # TypeScript (browser, via /api/chain)
> rootHex
"1dbe3ed77068eacf"   # identical to Rust + Nim`;
