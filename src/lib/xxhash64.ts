/**
 * Pure-TypeScript XXH64 implementation (zero dependencies).
 *
 * Reproduces the canonical xxHash XXH64 algorithm from
 * https://github.com/Cyan4973/xxHash so that the browser build of
 * GitAgentic produces byte-identical hashes to the Rust and Nim builds.
 *
 * BigInt is used for exact 64-bit modular arithmetic. XXH64 is the
 * *off-chain* evidence hash; the on-chain anchor still uses SHA-256 /
 * keccak256 (the cryptographic boundary).
 */

const MASK = 0xFFFFFFFFFFFFFFFFn;

const PRIME64_1 = 0x9E3779B185EBCA87n;
const PRIME64_2 = 0xC2B2AE3D27D4EB4Fn;
const PRIME64_3 = 0x165667B19E3779F9n;
const PRIME64_4 = 0x85EBCA77C2B2AE63n;
const PRIME64_5 = 0x27D4EB2F165667C5n;

const add = (a: bigint, b: bigint): bigint => (a + b) & MASK;
const mul = (a: bigint, b: bigint): bigint => (a * b) & MASK;
const sub = (a: bigint, b: bigint): bigint => (a - b) & MASK; // two's complement wrap

const rotl64 = (x: bigint, r: bigint): bigint =>
  ((x << r) | (x >> (64n - r))) & MASK;

function readU64Le(buf: Uint8Array, pos: number): bigint {
  let v = 0n;
  for (let i = 0; i < 8; i++) v |= BigInt(buf[pos + i]) << BigInt(8 * i);
  return v & MASK;
}

function readU32Le(buf: Uint8Array, pos: number): bigint {
  let v = 0n;
  for (let i = 0; i < 4; i++) v |= BigInt(buf[pos + i]) << BigInt(8 * i);
  return v & MASK;
}

function round(acc: bigint, input: bigint): bigint {
  return mul(rotl64(add(acc, mul(input, PRIME64_2)), 31n), PRIME64_1);
}

function mergeRound(acc: bigint, val: bigint): bigint {
  const v = round(0n, val);
  return add(mul(acc ^ v, PRIME64_1), PRIME64_4);
}

/**
 * Compute XXH64 of `input` with `seed` (default 0).
 *
 * Deterministic across all platforms: little-endian byte reads are
 * explicit, so the result matches Rust + Nim on any endianness.
 */
export function xxh64(input: Uint8Array, seed: bigint = 0n): bigint {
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
    h = add(
      add(add(rotl64(v1, 1n), rotl64(v2, 7n)), rotl64(v3, 12n)),
      rotl64(v4, 18n)
    );
    h = mergeRound(h, v1);
    h = mergeRound(h, v2);
    h = mergeRound(h, v3);
    h = mergeRound(h, v4);
  } else {
    h = add(seed, PRIME64_5);
  }

  h = add(h, BigInt(len));

  while (p + 8 <= len) {
    const k1 = round(0n, readU64Le(input, p));
    h ^= k1;
    h = add(mul(rotl64(h, 27n), PRIME64_1), PRIME64_4);
    p += 8;
  }

  if (p + 4 <= len) {
    h ^= mul(readU32Le(input, p), PRIME64_1);
    h = add(mul(rotl64(h, 23n), PRIME64_2), PRIME64_3);
    p += 4;
  }

  while (p < len) {
    h ^= mul(BigInt(input[p]), PRIME64_5);
    h = mul(rotl64(h, 11n), PRIME64_1);
    p += 1;
  }

  // avalanche
  h ^= h >> 33n;
  h = mul(h, PRIME64_2);
  h ^= h >> 29n;
  h = mul(h, PRIME64_3);
  h ^= h >> 32n;
  return h & MASK;
}

/** String overload — hashes UTF-8 bytes of `s`. */
export function xxh64String(s: string, seed: bigint = 0n): bigint {
  return xxh64(new TextEncoder().encode(s), seed);
}

/** XXH64 as 16-char lowercase hex. */
export function xxh64Hex(input: Uint8Array | string, seed: bigint = 0n): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return xxh64(bytes, seed).toString(16).padStart(16, "0");
}

/** BigInt -> 16-char lowercase hex. */
export function toHex16(v: bigint): string {
  return (v & MASK).toString(16).padStart(16, "0");
}

/**
 * Derive a 40-char lowercase hex commit id from a u64 code hash.
 *
 * Shared formula across Rust / Nim / TypeScript:
 *   a = to_hex16(code_hash)            // 16 chars
 *   b = to_hex16(code_hash * P3)       // 16 chars
 *   c = to_hex16(code_hash * P5)[0:8]  // 8 chars (high 32 bits)
 *   commit = a + b + c                 // 40 chars
 *
 * This is a synthetic stand-in for the real git commit SHA in demos; the
 * real protocol would use the actual commit hash. It exists only so the
 * receipt encoding — and therefore the Merkle root — is identical across
 * all three language builds.
 */
export function toHex40(v: bigint): string {
  const a = toHex16(v);
  const b = toHex16(mul(v, PRIME64_3));
  const c = toHex16(mul(v, PRIME64_5)).slice(0, 8);
  return a + b + c;
}
