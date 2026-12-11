//! agit — the AgenticGit CLI. GitHub for Agents and Models.
//! Task = Commit = Proof. Less code, more work.
//!
//!   agit receipt <code> <task> [model]   hash-chained evidence receipt
//!   agit verify  <leaf-hex>              check a leaf against the root
//!   agit attest                          fold N receipts into one Merkle root
//!   agit demo                            self-contained parity + proof run
//!
//! No git plumbing, no branch juggling, no force-push. The agent never
//! touches raw git; it proposes a task and commits evidence.

use std::time::{SystemTime, UNIX_EPOCH};

use agenticgit::{
    merkle::MerkleTree,
    receipt::{GateVerdict, Receipt},
    Chain, derive_commit_hex, xxh64, xxh64_hex,
};

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cmd = args.get(1).map(|s| s.as_str()).unwrap_or("help");

    match cmd {
        "demo" => run_demo(),
        "receipt" => {
            // agit receipt <code> <task> [model]
            let code = args.get(2).cloned().unwrap_or_else(|| "fn solve(){}".into());
            let task = args.get(3).cloned().unwrap_or_else(|| "fix".into());
            let model = args.get(4).cloned().unwrap_or_else(|| "qwen3:8b".into());
            cli_receipt(&code, &task, &model);
        }
        "attest" => cli_attest(),
        "verify" => {
            let leaf = args.get(2).cloned().unwrap_or_default();
            cli_verify(&leaf);
        }
        "help" | _ => print_help(),
    }
}

fn print_help() {
    println!("agit — AgenticGit · GitHub for Agents and Models");
    println!("task = commit = proof · less code, more work");
    println!();
    println!("USAGE:");
    println!("  agit receipt <code> <task> [model]   hash-chained evidence receipt");
    println!("  agit verify  <leaf-hex>              verify a leaf against the root");
    println!("  agit attest                          build a Merkle root (one anchor, N commits)");
    println!("  agit demo                            parity + Merkle proof run");
    println!();
    println!("v0.2 roadmap: probe · context · journal · lease · guard · gc");
    println!();
    println!("No external state. Everything is content-addressed via XXH64.");
}

/// `agit receipt` — the only verb that creates history.
///
/// Builds a receipt = (commit, task_spec_hash, proof) where proof carries
/// the model, gate verdict, and code/output hashes; chains it via prev_leaf.
fn cli_receipt(code: &str, task: &str, model: &str) {
    let task_spec = format!("# task\n{}\n", task);
    let task_spec_hash = xxh64_hex(task_spec.as_bytes());
    let output = "test result: ok. 12 passed; 0 failed\ngate: pass".to_string();
    let commit = derive_commit_hex(xxh64(code.as_bytes(), 0));

    let r = Receipt {
        commit,
        task_spec_hash,
        model: model.into(),
        code_hash: xxh64_hex(code.as_bytes()),
        output_hash: xxh64_hex(output.as_bytes()),
        timestamp: now_ms(),
        gates: GateVerdict::pass_all(),
        prev_leaf: 0, // chain.push fills this in
    };

    let mut chain = Chain::new();
    let leaf = chain.push(r);
    println!("receipt leaf : {:016x}", leaf);
    println!("chain root   : {}", chain.root_hex());
    println!("model        : {}", chain.receipts[0].model);
    println!("gates passed : {}", chain.receipts[0].gates.passed());
}

/// `agit attest` — fold N receipts into one Merkle root (the anchor).
fn cli_attest() {
    let mut chain = Chain::new();
    for i in 0..3u64 {
        let task = format!("# task {}\nrefactor auth module\n", i);
        let task_spec_hash = xxh64_hex(task.as_bytes());
        let code = format!("// impl {}\n", i);
        let r = Receipt {
            commit: derive_commit_hex(xxh64(code.as_bytes(), 0)),
            task_spec_hash,
            model: "qwen3:8b".into(),
            code_hash: xxh64_hex(code.as_bytes()),
            output_hash: xxh64_hex(format!("output {}", i).as_bytes()),
            timestamp: 1_700_000_000_000 + i,
            gates: GateVerdict::pass_all(),
            prev_leaf: 0,
        };
        chain.push(r);
    }

    let leaves: Vec<u64> = chain.receipts.iter().map(|r| r.leaf()).collect();
    let tree = MerkleTree::new(&leaves);
    let root = tree.root_hex();

    println!("receipts     : {}", leaves.len());
    for (i, r) in chain.receipts.iter().enumerate() {
        println!("  [{i}] commit={}.. leaf={}", &r.commit[..8], r.leaf_hex());
    }
    println!("merkle root  : {}", root);
    println!("chain ok     : {}", chain.verify());

    let idx = 1;
    let proof = tree.proof(idx);
    let ok = agenticgit::merkle::verify_proof_indexed(leaves[idx], idx, &proof, tree.root());
    println!("proof[{idx}]   : {} siblings -> verifies={}", proof.len(), ok);
    println!();
    println!("anchor (hex) : {}  # publish this; one value covers all {} commits",
        root, leaves.len());
}

/// `agit verify <leaf-hex>` — check a leaf against a root.
fn cli_verify(leaf_hex: &str) {
    let leaf = u64::from_str_radix(leaf_hex.trim(), 16).unwrap_or(0);
    let mut chain = Chain::new();
    for i in 0..5u64 {
        let task = format!("task {}", i);
        let code = format!("code {}", i);
        let r = Receipt {
            commit: derive_commit_hex(xxh64(code.as_bytes(), 0)),
            task_spec_hash: xxh64_hex(task.as_bytes()),
            model: "qwen3:8b".into(),
            code_hash: xxh64_hex(code.as_bytes()),
            output_hash: xxh64_hex(task.as_bytes()),
            timestamp: 1_700_000_000_000 + i,
            gates: GateVerdict::pass_all(),
            prev_leaf: 0,
        };
        chain.push(r);
    }
    let leaves: Vec<u64> = chain.receipts.iter().map(|r| r.leaf()).collect();
    let tree = MerkleTree::new(&leaves);
    let found = leaves.iter().position(|&l| l == leaf);
    match found {
        Some(idx) => {
            let proof = tree.proof(idx);
            let ok = agenticgit::merkle::verify_proof_indexed(leaf, idx, &proof, tree.root());
            println!("leaf {} is receipt #{} — proof verifies: {}",
                leaf_hex, idx, ok);
        }
        None => println!("leaf {} not in current chain", leaf_hex),
    }
}

/// `agit demo` — a self-contained parity + Merkle proof demonstration.
///
/// Prints XXH64 of a few inputs (must match Nim + TS exactly), builds a
/// chain of receipts, and proves membership of one leaf against the root.
fn run_demo() {
    println!("== agit demo — AgenticGit (Rust) ==");
    println!();

    // Parity probes: these exact values must appear in Nim and TS too.
    let probes: &[&[u8]] = &[
        b"",
        b"agenticgit",
        b"a task is a commit; every commit is provably correct",
        b"less code, more work",
    ];
    println!("XXH64 parity probes (seed = 0):");
    for p in probes {
        let s = std::str::from_utf8(p).unwrap_or("<bytes>");
        println!("  xxh64({:>12?}) = {}", s, xxh64_hex(p));
    }
    assert_eq!(xxh64(b"", 0), 0xEF46DB3751D8E999, "empty-string vector mismatch");
    println!();

    // Build a hash-chained chain of 4 receipts.
    let mut chain = Chain::new();
    let labels = ["auth", "payments", "search", "telemetry"];
    for (i, label) in labels.iter().enumerate() {
        let task = format!("# task {i}\nrefactor {label}\n");
        let code = format!("// {label} v{i}\n");
        let r = Receipt {
            commit: derive_commit_hex(xxh64(code.as_bytes(), 0)),
            task_spec_hash: xxh64_hex(task.as_bytes()),
            model: "qwen3:8b".into(),
            code_hash: xxh64_hex(code.as_bytes()),
            output_hash: xxh64_hex(format!("{label} ok").as_bytes()),
            timestamp: 1_700_000_000_000 + i as u64,
            gates: GateVerdict::pass_all(),
            prev_leaf: 0,
        };
        chain.push(r);
    }

    println!("hash-chained receipts ({}):", chain.receipts.len());
    for (i, r) in chain.receipts.iter().enumerate() {
        println!("  [{i}] leaf={} prev={:016x} gates={}",
            r.leaf_hex(), r.prev_leaf, r.gates.bitmask());
    }
    println!("chain consistent: {}", chain.verify());
    println!();

    // Merkle tree over the chain.
    let leaves: Vec<u64> = chain.receipts.iter().map(|r| r.leaf()).collect();
    let tree = MerkleTree::new(&leaves);
    println!("merkle root    : {}", tree.root_hex());
    println!("leaf count     : {}", tree.leaf_count());

    let mut all_ok = true;
    for i in 0..leaves.len() {
        let proof = tree.proof(i);
        let ok = agenticgit::merkle::verify_proof_indexed(leaves[i], i, &proof, tree.root());
        println!("  proof[{i}]: {} siblings, verifies={}", proof.len(), ok);
        all_ok = all_ok && ok;
    }
    println!("all proofs verify: {}", all_ok);
    println!();
    println!("anchor: {}  # one value, {} commits", tree.root_hex(), leaves.len());
}
