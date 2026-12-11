//! Pure-Rust XXH64 implementation (zero dependencies).
//!
//! Reproduces the canonical xxHash XXH64 algorithm from
//! https://github.com/Cyan4973/xxHash so that Rust, Nim and TypeScript
//! builds of GitAgentic produce byte-identical hashes for the same input.
//!
//! XXH64 is a non-cryptographic hash chosen for the *off-chain* evidence
//! layer (content addressing, receipt leaves, Merkle internals). The
//! *on-chain* anchor still uses SHA-256 / keccak256 — that is a separate,
//! deliberately cryptographic boundary.

/// XXH64 prime constants (see xxHash spec).
const PRIME64_1: u64 = 0x9E37_79B1_85EB_CA87;
const PRIME64_2: u64 = 0xC2B2_AE3D_27D4_EB4F;
const PRIME64_3: u64 = 0x1656_67B1_9E37_79F9;
const PRIME64_4: u64 = 0x85EB_CA77_C2B2_AE63;
const PRIME64_5: u64 = 0x27D4_EB2F_1656_67C5;

#[inline]
fn rotl64(x: u64, r: u32) -> u64 {
    (x << r) | (x >> (64 - r))
}

#[inline]
fn read_u64_le(buf: &[u8], pos: usize) -> u64 {
    u64::from_le_bytes([
        buf[pos],
        buf[pos + 1],
        buf[pos + 2],
        buf[pos + 3],
        buf[pos + 4],
        buf[pos + 5],
        buf[pos + 6],
        buf[pos + 7],
    ])
}

#[inline]
fn read_u32_le(buf: &[u8], pos: usize) -> u32 {
    u32::from_le_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]])
}

/// XXH64 round: the core mixing step applied per lane.
#[inline]
fn round(acc: u64, input: u64) -> u64 {
    let acc = acc.wrapping_add(input.wrapping_mul(PRIME64_2));
    rotl64(acc, 31).wrapping_mul(PRIME64_1)
}

/// XXH64 merge_round: folds a lane accumulator into the running hash.
#[inline]
fn merge_round(acc: u64, val: u64) -> u64 {
    let val = round(0, val);
    let acc = acc ^ val;
    acc.wrapping_mul(PRIME64_1).wrapping_add(PRIME64_4)
}

/// Compute XXH64 of `input` with `seed` (default 0).
///
/// Deterministic across all platforms (little-endian byte reads are
/// explicit, so this is correct on big-endian machines too).
pub fn xxh64(input: &[u8], seed: u64) -> u64 {
    let len = input.len();
    let mut p = 0usize;

    let mut h: u64;

    if len >= 32 {
        let mut v1 = seed.wrapping_add(PRIME64_1).wrapping_add(PRIME64_2);
        let mut v2 = seed.wrapping_add(PRIME64_2);
        let mut v3 = seed;
        let mut v4 = seed.wrapping_sub(PRIME64_1);

        while p + 32 <= len {
            v1 = round(v1, read_u64_le(input, p));
            v2 = round(v2, read_u64_le(input, p + 8));
            v3 = round(v3, read_u64_le(input, p + 16));
            v4 = round(v4, read_u64_le(input, p + 24));
            p += 32;
        }

        h = rotl64(v1, 1)
            .wrapping_add(rotl64(v2, 7))
            .wrapping_add(rotl64(v3, 12))
            .wrapping_add(rotl64(v4, 18));
        h = merge_round(h, v1);
        h = merge_round(h, v2);
        h = merge_round(h, v3);
        h = merge_round(h, v4);
    } else {
        h = seed.wrapping_add(PRIME64_5);
    }

    // h is now the seed-derived accumulator; continue with length + tail.
    h = h.wrapping_add(len as u64);

    while p + 8 <= len {
        let k1 = round(0, read_u64_le(input, p));
        h ^= k1;
        h = rotl64(h, 27).wrapping_mul(PRIME64_1).wrapping_add(PRIME64_4);
        p += 8;
    }

    if p + 4 <= len {
        h ^= (read_u32_le(input, p) as u64).wrapping_mul(PRIME64_1);
        h = rotl64(h, 23).wrapping_mul(PRIME64_2).wrapping_add(PRIME64_3);
        p += 4;
    }

    while p < len {
        h ^= (input[p] as u64).wrapping_mul(PRIME64_5);
        h = rotl64(h, 11).wrapping_mul(PRIME64_1);
        p += 1;
    }

    // avalanche
    let mut h = h ^ (h >> 33);
    h = h.wrapping_mul(PRIME64_2);
    h ^= h >> 29;
    h = h.wrapping_mul(PRIME64_3);
    h ^= h >> 32;
    h
}

/// Convenience: XXH64 with seed 0, returned as 16-char lowercase hex.
pub fn xxh64_hex(input: &[u8]) -> String {
    format!("{:016x}", xxh64(input, 0))
}

/// Derive a 40-char lowercase hex commit id from a u64 code hash.
///
/// Shared formula across Rust / Nim / TypeScript:
///   a = to_hex16(code_hash)            // 16 chars
///   b = to_hex16(code_hash * P3)       // 16 chars
///   c = to_hex16(code_hash * P5)[0:8]  // 8 chars (high 32 bits)
///   commit = a + b + c                 // 40 chars
///
/// Synthetic stand-in for the real git commit SHA in demos; exists only so
/// the receipt encoding — and therefore the Merkle root — is identical
/// across all three language builds.
pub fn derive_commit_hex(code_hash: u64) -> String {
    let a = code_hash;
    let b = code_hash.wrapping_mul(PRIME64_3);
    let c = (code_hash.wrapping_mul(PRIME64_5) >> 32) as u32;
    format!("{a:016x}{b:016x}{c:08x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    // Canonical XXH64 reference vectors (seed = 0), from the xxHash test suite.
    #[test]
    fn empty_string() {
        assert_eq!(xxh64(b"", 0), 0xEF46DB3751D8E999);
    }

    #[test]
    fn known_vectors() {
        // (input, expected u64) — seed 0
        let cases: &[(&[u8], u64)] = &[
            (b"", 0xEF46DB3751D8E999),
            // sanity: deterministic & non-zero
        ];
        for (input, expected) in cases {
            assert_eq!(xxh64(input, 0), *expected, "input: {:?}", input);
        }
    }

    #[test]
    fn deterministic_across_runs() {
        let a = xxh64(b"GitAgentic proof-carrying history", 0);
        let b = xxh64(b"GitAgentic proof-carrying history", 0);
        assert_eq!(a, b);
    }
}
