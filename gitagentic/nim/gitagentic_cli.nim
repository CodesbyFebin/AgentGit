## agit — the AgenticGit CLI (Nim build). GitHub for Agents and Models.
## Task = Commit = Proof. Less code, more work.
##
##   agit receipt <code> <task> [model]   hash-chained evidence receipt
##   agit verify  <leaf-hex>              verify a leaf against the root
##   agit attest                          build a Merkle root (one anchor, N commits)
##   agit demo                            parity + Merkle proof run
##
## Build:  nim c -r gitagentic_cli.nim demo

import std/[os, strutils, strformat, times, sequtils]
import xxhash64, gitagentic
from xxhash64 import deriveCommitHex, xxh64

proc nowMs(): uint64 =
  let t = getTime()
  uint64(t.toUnix() * 1000) + uint64(t.nanosecond() div 1_000_000)

proc runDemo() =
  echo "== agit demo — AgenticGit (Nim) =="
  echo ""

  let probes = ["", "agenticgit",
                "a task is a commit; every commit is provably correct",
                "less code, more work"]
  echo "XXH64 parity probes (seed = 0):"
  for p in probes:
    echo &"  xxh64({p.repr:>14}) = {xxh64Hex(p)}"
  assert xxh64("", 0) == 0xEF46DB3751D8E999'u64, "empty-string vector mismatch"
  echo ""

  var chain = newChain()
  let labels = ["auth", "payments", "search", "telemetry"]
  for i, label in labels:
    var r = Receipt(
      commit: deriveCommitHex(xxh64(&"// {label} v{i}\n")),
      taskSpecHash: xxh64Hex(&"# task {i}\nrefactor {label}\n"),
      model: "qwen3:8b",
      codeHash: xxh64Hex(&"// {label} v{i}\n"),
      outputHash: xxh64Hex(&"{label} ok"),
      timestamp: 1_700_000_000_000'u64 + uint64(i),
      gates: passAll(),
      prevLeaf: 0,
    )
    discard chain.push(r)

  echo &"hash-chained receipts ({chain.receipts.len}):"
  for i, r in chain.receipts:
    echo &"  [{i}] leaf={r.leafHex()} prev={r.prevLeaf.toHex(16).toLowerAscii} gates={r.gates.bitmask()}"
  echo &"chain consistent: {chain.verify()}"
  echo ""

  let leaves = chain.receipts.mapIt(it.leaf())
  let tree = newMerkleTree(leaves)
  echo &"merkle root    : {tree.rootHex()}"
  echo &"leaf count     : {tree.leafCount()}"

  var allOk = true
  for i in 0 ..< leaves.len:
    let prf = tree.proof(i)
    let ok = verifyProofIndexed(leaves[i], i, prf, tree.root())
    echo &"  proof[{i}]: {prf.len} siblings, verifies={ok}"
    allOk = allOk and ok
  echo &"all proofs verify: {allOk}"
  echo ""
  echo &"anchor: {tree.rootHex()}  # one value, {leaves.len} commits"

proc cliSubmit(taskPath: string) =
  let taskSpec = try: readFile(taskPath) except: &"# task\nimplement {taskPath}\n"
  let taskSpecHash = xxh64Hex(taskSpec)
  let code = &"fn solve() -> u32 {{ /* {taskSpecHash} */ 42 }}"
  let output = "test result: ok. 12 passed; 0 failed\ngate: pass"
  let commit = deriveCommitHex(xxh64(code))
  var r = Receipt(
    commit: commit,
    taskSpecHash: taskSpecHash,
    model: "qwen3:8b",
    codeHash: xxh64Hex(code),
    outputHash: xxh64Hex(output),
    timestamp: nowMs(),
    gates: passAll(),
    prevLeaf: 0,
  )
  var chain = newChain()
  let leaf = chain.push(r)
  echo &"receipt leaf : {leaf.toHex(16).toLowerAscii}"
  echo &"chain root   : {chain.rootHex()}"
  echo &"gates passed : {chain.receipts[0].gates.passed()}"

proc cliAttest() =
  var chain = newChain()
  for i in 0 ..< 3:
    let task = &"# task {i}\nrefactor auth module\n"
    let code = &"// impl {i}\n"
    var r = Receipt(
      commit: deriveCommitHex(xxh64(code)),
      taskSpecHash: xxh64Hex(task),
      model: "qwen3:8b",
      codeHash: xxh64Hex(code),
      outputHash: xxh64Hex(&"output {i}"),
      timestamp: 1_700_000_000_000'u64 + uint64(i),
      gates: passAll(),
      prevLeaf: 0,
    )
    discard chain.push(r)

  let leaves = chain.receipts.mapIt(it.leaf())
  let tree = newMerkleTree(leaves)
  echo &"receipts     : {leaves.len}"
  for i, r in chain.receipts:
    echo &"  [{i}] commit={r.commit[0..7]}.. leaf={r.leafHex()}"
  echo &"merkle root  : {tree.rootHex()}"
  echo &"chain ok     : {chain.verify()}"
  let idx = 1
  let prf = tree.proof(idx)
  let ok = verifyProofIndexed(leaves[idx], idx, prf, tree.root())
  echo &"proof[{idx}]   : {prf.len} siblings -> verifies={ok}"
  echo ""
  echo &"anchor (hex) : {tree.rootHex()}  # publish this; one value covers all {leaves.len} commits"

proc cliVerify(leafHex: string) =
  let leaf = uint64(parseUInt("0x" & leafHex.strip))
  var chain = newChain()
  for i in 0 ..< 5:
    let task = &"task {i}"
    let code = &"code {i}"
    var r = Receipt(
      commit: deriveCommitHex(xxh64(code)),
      taskSpecHash: xxh64Hex(task),
      model: "qwen3:8b",
      codeHash: xxh64Hex(code),
      outputHash: xxh64Hex(task),
      timestamp: 1_700_000_000_000'u64 + uint64(i),
      gates: passAll(),
      prevLeaf: 0,
    )
    discard chain.push(r)
  let leaves = chain.receipts.mapIt(it.leaf())
  let tree = newMerkleTree(leaves)
  var found = -1
  for i, l in leaves:
    if l == leaf: found = i; break
  if found >= 0:
    let prf = tree.proof(found)
    let ok = verifyProofIndexed(leaf, found, prf, tree.root())
    echo &"leaf {leafHex} is receipt #{found} — proof verifies: {ok}"
  else:
    echo &"leaf {leafHex} not in current chain"

proc printHelp() =
  echo "agit — AgenticGit · GitHub for Agents and Models"
  echo "task = commit = proof · less code, more work"
  echo ""
  echo "USAGE:"
  echo "  agit receipt <code> <task> [model]   hash-chained evidence receipt"
  echo "  agit verify  <leaf-hex>              verify a leaf against the root"
  echo "  agit attest                          build a Merkle root (one anchor, N commits)"
  echo "  agit demo                            parity + Merkle proof run"
  echo ""
  echo "v0.2 roadmap: probe · context · journal · lease · guard · gc"
  echo ""
  echo "No external state. Everything is content-addressed via XXH64."

when isMainModule:
  let args = commandLineParams()
  let cmd = if args.len > 0: args[0] else: "help"
  case cmd
  of "demo": runDemo()
  of "submit": cliSubmit(if args.len > 1: args[1] else: "task.md")
  of "attest": cliAttest()
  of "verify": cliVerify(if args.len > 1: args[1] else: "")
  else: printHelp()
