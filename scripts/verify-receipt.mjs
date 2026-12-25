#!/usr/bin/env node
/**
 * Offline receipt verifier — no server, no shared secret.
 *
 *   node scripts/verify-receipt.mjs <receipt.json> <public-key.pem> [--fingerprint <sha256>] [--require-anchor]
 *
 * Modes: with --fingerprint the key is pinned to a fingerprint you trust and
 * `anchor` is "pinned"; without it the result proves only that the signature
 * matches the supplied key (`anchor` "unpinned") — signature integrity, not
 * signer identity. --require-anchor refuses the unpinned case outright.
 *
 * receipt.json is the v2 evidence object: { "body": { …agentgit/receipt.v2… },
 * "signature": "<base64 ed25519>" } — the `v2.body` and `v2.signature` fields
 * returned by GET /api/receipts/:id. The public key is the account's
 * `publicKeyPem` from GET /api/keys/signing; --fingerprint pins it.
 *
 * Exits 0 when the SHA-256 leaf matches the body and the Ed25519 signature
 * verifies under the given (pinned) key; 1 otherwise.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

function canonicalJson(value) {
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, walk(x)])
      );
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

const [receiptPath, keyPath, ...rest] = process.argv.slice(2);
if (!receiptPath || !keyPath) {
  console.error("usage: node scripts/verify-receipt.mjs <receipt.json> <public-key.pem> [--fingerprint <sha256>]");
  process.exit(2);
}

const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
const pem = readFileSync(keyPath, "utf8").trimEnd() + "\n";
const body = receipt.body ?? receipt;
const signature = receipt.signature ?? receipt.ed25519Sig ?? "";
const bytes = Buffer.from(canonicalJson(body), "utf8");
const leaf = createHash("sha256").update(bytes).digest("hex");

let signatureValid = false;
try {
  signatureValid = verify(null, bytes, createPublicKey(pem), Buffer.from(signature, "base64"));
} catch {
  signatureValid = false;
}

const fingerprint = createHash("sha256").update(pem, "utf8").digest("hex");
const pinIndex = rest.indexOf("--fingerprint");
const pinned = pinIndex >= 0 ? rest[pinIndex + 1] : null;
const requireAnchor = rest.includes("--require-anchor");
const anchor = pinned ? "pinned" : "unpinned";
const anchorTrusted = pinned ? pinned === fingerprint : false;
const anchorOk = pinned ? anchorTrusted : !requireAnchor;

const out = {
  leaf,
  signatureValid,
  fingerprint,
  anchor,
  anchorTrusted,
  anchorOk,
  verified: signatureValid && anchorOk,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.verified ? 0 : 1);
