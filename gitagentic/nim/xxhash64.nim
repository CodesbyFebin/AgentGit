## Pure-Nim XXH64 implementation (zero dependencies).
##
## Reproduces the canonical xxHash XXH64 algorithm from
## https://github.com/Cyan4973/xxHash so that Nim, Rust and TypeScript
## builds of GitAgentic produce byte-identical hashes for the same input.
##
## XXH64 is the *off-chain* evidence hash (content addressing, receipt
## leaves, Merkle internals). The on-chain anchor still uses SHA-256 /
## keccak256 — that is the cryptographic boundary.
import std/strutils

const
  Prime64_1: uint64 = 0x9E3779B185EBCA87'u64
  Prime64_2: uint64 = 0xC2B2AE3D27D4EB4F'u64
  Prime64_3: uint64 = 0x165667B19E3779F9'u64
  Prime64_4: uint64 = 0x85EBCA77C2B2AE63'u64
  Prime64_5: uint64 = 0x27D4EB2F165667C5'u64

template rotl64(x: uint64, r: int): uint64 =
  ## Rotate-left for uint64. `r` is always 1..63 in XXH64, so the shift
  ## count `64 - r` is never 0 (which would be undefined).
  ((x shl r) or (x shr (64 - r)))

proc readU64Le(buf: openArray[byte], pos: int): uint64 {.inline.} =
  ## Explicit little-endian read — correct on any endianness.
  result = 0'u64
  result = result or (uint64(buf[pos])      shl 0)
  result = result or (uint64(buf[pos + 1])  shl 8)
  result = result or (uint64(buf[pos + 2])  shl 16)
  result = result or (uint64(buf[pos + 3])  shl 24)
  result = result or (uint64(buf[pos + 4])  shl 32)
  result = result or (uint64(buf[pos + 5])  shl 40)
  result = result or (uint64(buf[pos + 6])  shl 48)
  result = result or (uint64(buf[pos + 7])  shl 56)

proc readU32Le(buf: openArray[byte], pos: int): uint32 {.inline.} =
  result = 0'u32
  result = result or (uint32(buf[pos])     shl 0)
  result = result or (uint32(buf[pos + 1]) shl 8)
  result = result or (uint32(buf[pos + 2]) shl 16)
  result = result or (uint32(buf[pos + 3]) shl 24)

proc round(acc: uint64, input: uint64): uint64 {.inline.} =
  let acc = acc + input * Prime64_2
  rotl64(acc, 31) * Prime64_1

proc mergeRound(acc: uint64, val: uint64): uint64 {.inline.} =
  let val = round(0'u64, val)
  let acc = acc xor val
  acc * Prime64_1 + Prime64_4

proc xxh64*(input: openArray[byte], seed: uint64 = 0): uint64 =
  ## Compute XXH64 of `input` with `seed` (default 0).
  ##
  ## Deterministic across all platforms: little-endian byte reads are
  ## explicit, so the result is identical on big-endian machines too.
  let n = input.len
  var p = 0

  var h: uint64
  if n >= 32:
    var v1 = seed + Prime64_1 + Prime64_2
    var v2 = seed + Prime64_2
    var v3 = seed
    var v4 = seed - Prime64_1
    while p + 32 <= n:
      v1 = round(v1, readU64Le(input, p))
      v2 = round(v2, readU64Le(input, p + 8))
      v3 = round(v3, readU64Le(input, p + 16))
      v4 = round(v4, readU64Le(input, p + 24))
      p += 32
    h = rotl64(v1, 1) + rotl64(v2, 7) + rotl64(v3, 12) + rotl64(v4, 18)
    h = mergeRound(h, v1)
    h = mergeRound(h, v2)
    h = mergeRound(h, v3)
    h = mergeRound(h, v4)
  else:
    h = seed + Prime64_5

  h = h + uint64(n)

  while p + 8 <= n:
    let k1 = round(0'u64, readU64Le(input, p))
    h = h xor k1
    h = rotl64(h, 27) * Prime64_1 + Prime64_4
    p += 8

  if p + 4 <= n:
    h = h xor (uint64(readU32Le(input, p)) * Prime64_1)
    h = rotl64(h, 23) * Prime64_2 + Prime64_3
    p += 4

  while p < n:
    h = h xor (uint64(input[p]) * Prime64_5)
    h = rotl64(h, 11) * Prime64_1
    p += 1

  # avalanche
  h = h xor (h shr 33)
  h = h * Prime64_2
  h = h xor (h shr 29)
  h = h * Prime64_3
  h = h xor (h shr 32)
  h

proc xxh64*(s: string, seed: uint64 = 0): uint64 {.inline.} =
  ## String overload — hashes the UTF-8 bytes of `s`.
  xxh64(toOpenArrayByte(s, 0, s.high), seed)

proc xxh64Hex*(input: openArray[byte], seed: uint64 = 0): string =
  ## XXH64 with seed 0, as 16-char lowercase hex.
  result = xxh64(input, seed).toHex(16).toLowerAscii

proc xxh64Hex*(s: string, seed: uint64 = 0): string {.inline.} =
  xxh64Hex(toOpenArrayByte(s, 0, s.high), seed)

proc toHex16*(v: uint64): string =
  ## 16-char lowercase hex of a u64 (big-endian / most-significant first).
  v.toHex(16).toLowerAscii

proc deriveCommitHex*(codeHash: uint64): string =
  ## Derive a 40-char lowercase hex commit id from a u64 code hash.
  ##
  ## Shared formula across Rust / Nim / TypeScript:
  ##   a = to_hex16(code_hash)            // 16 chars
  ##   b = to_hex16(code_hash * P3)       // 16 chars
  ##   c = to_hex16(code_hash * P5)[0:8]  // 8 chars (high 32 bits)
  ##   commit = a + b + c                 // 40 chars
  let a = toHex16(codeHash)
  let b = toHex16(codeHash * Prime64_3)
  let c = toHex16(codeHash * Prime64_5).substr(0, 7) # first 8 chars
  a & b & c

when isMainModule:
  import std/unittest
  suite "xxhash64 parity":
    test "empty string vector":
      check(xxh64("", 0) == 0xEF46DB3751D8E999'u64)
    test "deterministic":
      let a = xxh64("GitAgentic proof-carrying history")
      let b = xxh64("GitAgentic proof-carrying history")
      check(a == b)
    test "hex format":
      check(xxh64Hex("").len == 16)
