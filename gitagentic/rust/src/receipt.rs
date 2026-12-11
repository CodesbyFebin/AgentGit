//! Canonical binary encoding for GitAgentic evidence.
//!
//! One spec, three languages (Rust / Nim / TypeScript). Every field is
//! length-prefixed so the layout is unambiguous and order-independent at
//! the byte level. This is what makes a receipt hash identical whether it
//! is computed in Rust, Nim or the browser.
//!
//! ```text
//! leaf_input :=
//!   u32_le(len(commit))         || commit_bytes
//!   u32_le(len(task_spec_hash)) || task_spec_hash_bytes
//!   u32_le(len(model))          || model_bytes
//!   u32_le(len(code_hash))      || code_hash_bytes
//!   u32_le(len(output_hash))    || output_hash_bytes
//!   u64_le(timestamp)
//!   u8   (gate_bitmask)
//!   u64_le(prev_leaf)           // raw u64 of the previous receipt's leaf
//!
//! leaf := XXH64(leaf_input, seed = 0)
//! ```
//!
//! `gate_bitmask` packs the gate verdict into one byte:
//! bit0 build · bit1 tests_pass · bit2 lint_clean · bit3 api_stable ·
//! bit4 size_ok · bit5 test_not_weakened.

use crate::xxhash64::xxh64;

/// Gate verdict — the deterministic predicate a commit must satisfy.
///
/// Mirrors the VeriCommit-style gate stack, but here it is just data:
/// the *proof* that this verdict was honestly computed lives elsewhere.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct GateVerdict {
    pub build: bool,
    pub tests_pass: bool,
    pub lint_clean: bool,
    pub api_stable: bool,
    pub size_ok: bool,
    pub test_not_weakened: bool,
}

impl GateVerdict {
    /// All-pass verdict — the happy path agents aim for.
    pub fn pass_all() -> Self {
        Self {
            build: true,
            tests_pass: true,
            lint_clean: true,
            api_stable: true,
            size_ok: true,
            test_not_weakened: true,
        }
    }

    pub fn passed(&self) -> bool {
        self.build
            && self.tests_pass
            && self.lint_clean
            && self.api_stable
            && self.size_ok
            && self.test_not_weakened
    }

    pub fn bitmask(&self) -> u8 {
        let mut m = 0u8;
        if self.build {
            m |= 1 << 0;
        }
        if self.tests_pass {
            m |= 1 << 1;
        }
        if self.lint_clean {
            m |= 1 << 2;
        }
        if self.api_stable {
            m |= 1 << 3;
        }
        if self.size_ok {
            m |= 1 << 4;
        }
        if self.test_not_weakened {
            m |= 1 << 5;
        }
        m
    }

    pub fn from_bitmask(m: u8) -> Self {
        Self {
            build: m & (1 << 0) != 0,
            tests_pass: m & (1 << 1) != 0,
            lint_clean: m & (1 << 2) != 0,
            api_stable: m & (1 << 3) != 0,
            size_ok: m & (1 << 4) != 0,
            test_not_weakened: m & (1 << 5) != 0,
        }
    }
}

/// An evidence receipt — one per agent commit. Hash-chained by `prev_leaf`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Receipt {
    pub commit: String,
    pub task_spec_hash: String,
    pub model: String,
    pub code_hash: String,
    pub output_hash: String,
    pub timestamp: u64,
    pub gates: GateVerdict,
    /// Raw u64 leaf of the previous receipt in the chain (0 for genesis).
    pub prev_leaf: u64,
}

impl Receipt {
    /// Canonical byte encoding of this receipt (see module docs).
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

    /// The Merkle leaf for this receipt: XXH64 of the canonical encoding.
    pub fn leaf(&self) -> u64 {
        xxh64(&self.encode(), 0)
    }

    /// Leaf as 16-char lowercase hex (what `gitag attest` publishes).
    pub fn leaf_hex(&self) -> String {
        format!("{:016x}", self.leaf())
    }
}

fn write_lp_str(out: &mut Vec<u8>, s: &str) {
    let bytes = s.as_bytes();
    out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(bytes);
}

/// Genesis prev_leaf — the chain starts from zero.
pub const GENESIS_PREV_LEAF: u64 = 0;
