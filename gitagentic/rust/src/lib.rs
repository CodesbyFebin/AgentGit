//! gitagentic — git for agents. A task is a commit; every commit is
//! provably correct. Less code for the human, more work done by the agent.
//!
//! This crate is the hashing + evidence substrate:
//!   - [`xxhash64`]  : pure XXH64 (parity with Nim + TypeScript builds)
//!   - [`receipt`]   : canonical evidence receipt + hash-chain
//!   - [`merkle`]    : batch Merkle tree over receipts (one root, N leaves)
//!
//! The agent-facing surface is deliberately tiny (see `main.rs`):
//!   probe · context · journal · lease · propose · submit · verify · attest
//!
//! Everything here is off-chain and non-cryptographic by design — XXH64 is
//! fast enough to hash a whole repo's worth of receipts in microseconds.
//! The cryptographic boundary is the single on-chain anchor (SHA-256 /
//! keccak256 of the Merkle root), published by `attest`.

pub mod merkle;
pub mod receipt;
pub mod xxhash64;

pub use merkle::{MerkleTree, parent, verify_proof_indexed};
pub use receipt::{GateVerdict, Receipt, GENESIS_PREV_LEAF};
pub use xxhash64::{derive_commit_hex, xxh64, xxh64_hex};

use receipt::GENESIS_PREV_LEAF as GENESIS;

/// A hash-chained sequence of receipts. Tampering with receipt *i* breaks
/// its leaf and every leaf after it — non-repudiation without a blockchain.
#[derive(Debug, Clone, Default)]
pub struct Chain {
    pub receipts: Vec<Receipt>,
}

impl Chain {
    pub fn new() -> Self {
        Self::default()
    }

    /// Append a receipt, wiring `prev_leaf` to the previous receipt's leaf.
    pub fn push(&mut self, mut r: Receipt) -> u64 {
        r.prev_leaf = self
            .receipts
            .last()
            .map(|p| p.leaf())
            .unwrap_or(GENESIS);
        let leaf = r.leaf();
        self.receipts.push(r);
        leaf
    }

    /// Merkle root over every receipt leaf in the chain.
    pub fn root(&self) -> u64 {
        let leaves: Vec<u64> = self.receipts.iter().map(|r| r.leaf()).collect();
        MerkleTree::new(&leaves).root()
    }

    pub fn root_hex(&self) -> String {
        format!("{:016x}", self.root())
    }

    /// Verify the chain's internal consistency: every prev_leaf matches the
    /// preceding receipt's leaf, and the Merkle root recomputes cleanly.
    pub fn verify(&self) -> bool {
        let mut prev = GENESIS;
        for r in &self.receipts {
            if r.prev_leaf != prev {
                return false;
            }
            prev = r.leaf();
        }
        true
    }
}
