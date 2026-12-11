//! Binary Merkle tree over XXH64 leaves.
//!
//! Convention (shared with Nim + TypeScript):
//!   - leaves are `u64` (XXH64 output), serialised as 8-byte little-endian.
//!   - parent = XXH64(left_le_bytes || right_le_bytes, seed = 0).
//!   - odd levels duplicate the last node so the level becomes even.
//!   - an empty leaf set has root `0`.
//!
//! One 16-char hex root covers N receipts. The on-chain anchor is a single
//! `bytes32` (SHA-256 of the root, or the root itself padded) — that is the
//! "one anchor for 100 commits costs the same as 1000" property.

use crate::xxhash64::xxh64;

/// A Merkle tree built from XXH64 leaves.
#[derive(Debug, Clone)]
pub struct MerkleTree {
    /// All levels, bottom-up. `levels[0]` = leaves, last = [root].
    levels: Vec<Vec<u64>>,
}

impl MerkleTree {
    /// Build a tree from raw `u64` leaves.
    pub fn new(leaves: &[u64]) -> Self {
        if leaves.is_empty() {
            return Self { levels: vec![vec![]] };
        }
        let mut levels: Vec<Vec<u64>> = vec![leaves.to_vec()];
        loop {
            let current = levels.last().unwrap();
            if current.len() == 1 {
                break;
            }
            levels.push(parent_level(current));
        }
        Self { levels }
    }

    /// Root hash (`u64`). `0` for an empty tree.
    pub fn root(&self) -> u64 {
        self.levels
            .last()
            .and_then(|top| top.first().copied())
            .unwrap_or(0)
    }

    /// Root as 16-char lowercase hex.
    pub fn root_hex(&self) -> String {
        format!("{:016x}", self.root())
    }

    /// Number of leaves.
    pub fn leaf_count(&self) -> usize {
        self.levels.first().map(|l| l.len()).unwrap_or(0)
    }

    /// Merkle proof for leaf `index`: ordered list of sibling hashes from
    /// the bottom up. Each entry is the sibling `u64` at that level.
    ///
    /// Verify by folding: `acc` starts at `leaves[index]`; at each level,
    /// if `index` is even, `acc = parent(acc, sibling)`, else
    /// `acc = parent(sibling, acc)`. Compare final `acc` to `root()`.
    pub fn proof(&self, index: usize) -> Vec<u64> {
        if self.levels.is_empty() || self.levels[0].is_empty() {
            return vec![];
        }
        let mut idx = index;
        let mut siblings = Vec::new();
        for level in 0..(self.levels.len() - 1) {
            let current = &self.levels[level];
            // account for duplication of the last node on odd levels
            let sibling_idx = if idx % 2 == 0 { idx + 1 } else { idx - 1 };
            let sibling = if sibling_idx < current.len() {
                current[sibling_idx]
            } else {
                // duplicated last node
                current[current.len() - 1]
            };
            siblings.push(sibling);
            idx /= 2;
        }
        siblings
    }
}

/// Compute the next level up from a given level.
fn parent_level(level: &[u64]) -> Vec<u64> {
    let mut next = Vec::with_capacity((level.len() + 1) / 2);
    let mut i = 0;
    while i < level.len() {
        let left = level[i];
        let right = if i + 1 < level.len() {
            level[i + 1]
        } else {
            // odd count: duplicate last
            left
        };
        next.push(parent(left, right));
        i += 2;
    }
    next
}

/// parent = XXH64(left_le || right_le, 0)
pub fn parent(left: u64, right: u64) -> u64 {
    let mut buf = [0u8; 16];
    buf[..8].copy_from_slice(&left.to_le_bytes());
    buf[8..].copy_from_slice(&right.to_le_bytes());
    xxh64(&buf, 0)
}

/// Verify a proof against a known root.
pub fn verify_proof(leaf: u64, proof: &[u64], root: u64) -> bool {
    let acc = leaf;
    // We do not know the index here, so the caller must pair direction with
    // the standard "sibling on the right if even" rule. For the symmetric
    // duplication scheme, order matters: parent(a,b) != parent(b,a) in
    // general. This helper assumes leaf is always the *left* of its pair
    // at every level — use `verify_proof_indexed` for the real check.
    let mut acc_left = acc;
    let mut acc_right = acc;
    for &sib in proof {
        acc_left = parent(acc_left, sib);
        acc_right = parent(sib, acc_right);
    }
    acc_left == root || acc_right == root
}

/// Verify a proof knowing the leaf's index — the correct, unambiguous check.
pub fn verify_proof_indexed(leaf: u64, mut index: usize, proof: &[u64], root: u64) -> bool {
    let mut acc = leaf;
    for &sib in proof {
        if index % 2 == 0 {
            acc = parent(acc, sib);
        } else {
            acc = parent(sib, acc);
        }
        index /= 2;
    }
    acc == root
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::xxhash64::xxh64;

    #[test]
    fn empty_root_is_zero() {
        let t = MerkleTree::new(&[]);
        assert_eq!(t.root(), 0);
    }

    #[test]
    fn single_leaf_root_equals_leaf() {
        let leaves = vec![xxh64(b"hello", 0)];
        let t = MerkleTree::new(&leaves);
        assert_eq!(t.root(), leaves[0]);
    }

    #[test]
    fn proof_roundtrips() {
        let leaves: Vec<u64> = (0..7u64).map(|i| xxh64(&i.to_le_bytes(), 0)).collect();
        let t = MerkleTree::new(&leaves);
        let root = t.root();
        for i in 0..leaves.len() {
            let proof = t.proof(i);
            assert!(
                verify_proof_indexed(leaves[i], i, &proof, root),
                "proof failed for leaf {i}"
            );
        }
    }

    #[test]
    fn tampered_leaf_fails() {
        let leaves: Vec<u64> = (0..5u64).map(|i| xxh64(&i.to_le_bytes(), 0)).collect();
        let t = MerkleTree::new(&leaves);
        let root = t.root();
        let proof = t.proof(2);
        // flip a bit in the leaf
        let bad_leaf = leaves[2] ^ 1;
        assert!(!verify_proof_indexed(bad_leaf, 2, &proof, root));
    }
}
