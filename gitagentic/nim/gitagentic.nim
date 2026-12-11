## gitagentic — git for agents. Task = commit, commit = proof.
##
## This module is the hashing + evidence substrate, mirroring the Rust crate
## byte-for-byte:
##   - `xxhash64`  : pure XXH64 (parity with Rust + TypeScript)
##   - `Receipt`   : canonical evidence receipt + hash-chain
##   - `MerkleTree`: batch Merkle tree over receipts (one root, N leaves)
##   - `Chain`     : hash-chained sequence of receipts
##
## Canonical receipt encoding (one spec, three languages):
##
## .. code-block:: text
##    leaf_input :=
##      u32_le(len(commit))         || commit_bytes
##      u32_le(len(task_spec_hash)) || task_spec_hash_bytes
##      u32_le(len(model))          || model_bytes
##      u32_le(len(code_hash))      || code_hash_bytes
##      u32_le(len(output_hash))    || output_hash_bytes
##      u64_le(timestamp)
##      u8   (gate_bitmask)
##      u64_le(prev_leaf)
##    leaf := XXH64(leaf_input, seed = 0)
##
## `gate_bitmask`: bit0 build · bit1 tests_pass · bit2 lint_clean ·
## bit3 api_stable · bit4 size_ok · bit5 test_not_weakened.

import std/[strutils, sequtils]
import xxhash64

const GenesisPrevLeaf*: uint64 = 0

type
  GateVerdict* = object
    build*: bool
    testsPass*: bool
    lintClean*: bool
    apiStable*: bool
    sizeOk*: bool
    testNotWeakened*: bool

  Receipt* = object
    commit*: string
    taskSpecHash*: string
    model*: string
    codeHash*: string
    outputHash*: string
    timestamp*: uint64
    gates*: GateVerdict
    prevLeaf*: uint64

proc passAll*(): GateVerdict =
  result = GateVerdict(build: true, testsPass: true, lintClean: true,
                       apiStable: true, sizeOk: true, testNotWeakened: true)

proc passed*(g: GateVerdict): bool =
  g.build and g.testsPass and g.lintClean and g.apiStable and g.sizeOk and g.testNotWeakened

proc bitmask*(g: GateVerdict): uint8 =
  var m: uint8 = 0
  if g.build: m = m or (1'u8 shl 0)
  if g.testsPass: m = m or (1'u8 shl 1)
  if g.lintClean: m = m or (1'u8 shl 2)
  if g.apiStable: m = m or (1'u8 shl 3)
  if g.sizeOk: m = m or (1'u8 shl 4)
  if g.testNotWeakened: m = m or (1'u8 shl 5)
  m

proc fromBitmask*(m: uint8): GateVerdict =
  result.build = (m and (1'u8 shl 0)) != 0
  result.testsPass = (m and (1'u8 shl 1)) != 0
  result.lintClean = (m and (1'u8 shl 2)) != 0
  result.apiStable = (m and (1'u8 shl 3)) != 0
  result.sizeOk = (m and (1'u8 shl 4)) != 0
  result.testNotWeakened = (m and (1'u8 shl 5)) != 0

proc writeU32Le(buf: var seq[byte], v: uint32) =
  buf.add(byte(v and 0xff))
  buf.add(byte((v shr 8) and 0xff))
  buf.add(byte((v shr 16) and 0xff))
  buf.add(byte((v shr 24) and 0xff))

proc writeU64Le(buf: var seq[byte], v: uint64) =
  for i in 0 ..< 8:
    buf.add(byte((v shr (8 * i)) and 0xff))

proc writeLpStr(buf: var seq[byte], s: string) =
  writeU32Le(buf, uint32(s.len))
  for b in s:
    buf.add(byte(b))

proc encode*(r: Receipt): seq[byte] =
  ## Canonical byte encoding of `r` (see module docs).
  result = newSeqOfCap[byte](128)
  result.writeLpStr(r.commit)
  result.writeLpStr(r.taskSpecHash)
  result.writeLpStr(r.model)
  result.writeLpStr(r.codeHash)
  result.writeLpStr(r.outputHash)
  result.writeU64Le(r.timestamp)
  result.add(r.gates.bitmask())
  result.writeU64Le(r.prevLeaf)

proc leaf*(r: Receipt): uint64 =
  ## Merkle leaf for `r`: XXH64 of the canonical encoding.
  let enc = r.encode()
  xxh64(enc, 0)

proc leafHex*(r: Receipt): string =
  ## Leaf as 16-char lowercase hex.
  r.leaf().toHex(16).toLowerAscii()

# ---- Merkle tree --------------------------------------------------------

proc merkleParent*(left, right: uint64): uint64 =
  ## parent = XXH64(left_le || right_le, 0)
  var buf: seq[byte] = newSeq[byte](0)
  buf.writeU64Le(left)
  buf.writeU64Le(right)
  xxh64(buf, 0)

proc parentLevel(level: seq[uint64]): seq[uint64] =
  result = newSeqOfCap[uint64]((level.len + 1) div 2)
  var i = 0
  while i < level.len:
    let left = level[i]
    let right = if i + 1 < level.len: level[i + 1] else: left
    result.add(merkleParent(left, right))
    i += 2

type
  MerkleTree* = object
    levels: seq[seq[uint64]]

proc newMerkleTree*(leaves: seq[uint64]): MerkleTree =
  if leaves.len == 0:
    result.levels = @[@[]]
    return
  result.levels = @[leaves]
  while result.levels[^1].len > 1:
    result.levels.add(parentLevel(result.levels[^1]))

proc root*(t: MerkleTree): uint64 =
  if t.levels.len == 0 or t.levels[^1].len == 0: return 0'u64
  t.levels[^1][0]

proc rootHex*(t: MerkleTree): string =
  t.root().toHex(16).toLowerAscii

proc leafCount*(t: MerkleTree): int =
  if t.levels.len == 0: 0 else: t.levels[0].len

proc proof*(t: MerkleTree, index: int): seq[uint64] =
  ## Sibling hashes from bottom up. Verify by folding with the index.
  if t.levels.len == 0 or t.levels[0].len == 0: return @[]
  var idx = index
  for level in 0 ..< t.levels.high:
    let cur = t.levels[level]
    let sibIdx = if idx mod 2 == 0: idx + 1 else: idx - 1
    let sib = if sibIdx < cur.len: cur[sibIdx] else: cur[cur.high]
    result.add(sib)
    idx = idx div 2

proc verifyProofIndexed*(leaf: uint64, index0: int, proof: seq[uint64], root: uint64): bool =
  ## Verify a proof knowing the leaf's index — the unambiguous check.
  var acc = leaf
  var idx = index0
  for sib in proof:
    if idx mod 2 == 0:
      acc = merkleParent(acc, sib)
    else:
      acc = merkleParent(sib, acc)
    idx = idx div 2
  acc == root

# ---- Hash-chained chain -------------------------------------------------

type
  Chain* = object
    receipts*: seq[Receipt]

proc newChain*(): Chain = Chain(receipts: @[])

proc push*(c: var Chain, r: var Receipt): uint64 =
  ## Append a receipt, wiring `prevLeaf` to the previous receipt's leaf.
  r.prevLeaf = if c.receipts.len > 0: c.receipts[^1].leaf() else: GenesisPrevLeaf
  let l = r.leaf()
  c.receipts.add(r)
  l

proc root*(c: Chain): uint64 =
  let leaves = c.receipts.mapIt(it.leaf())
  newMerkleTree(leaves).root()

proc rootHex*(c: Chain): string =
  c.root().toHex(16).toLowerAscii

proc verify*(c: Chain): bool =
  ## Check internal consistency: every prevLeaf matches the preceding leaf.
  var prev = GenesisPrevLeaf
  for r in c.receipts:
    if r.prevLeaf != prev: return false
    prev = r.leaf()
  true
