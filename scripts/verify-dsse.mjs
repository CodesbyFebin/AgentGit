#!/usr/bin/env node
/**
 * Offline DSSE verifier — no server, no shared secret.
 *
 *   node scripts/verify-dsse.mjs <envelope.json> <public-key.pem> [--fingerprint <sha256>] [--require-anchor]
 *
 * Checks the DSSE PAE signature over the envelope payload. Without a pinned
 * fingerprint the result is "unpinned" (signature integrity only); with
 * --fingerprint the key is pinned; --require-anchor refuses the unpinned case.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

function pae(payloadType, payload) {
  const type = Buffer.from(payloadType, "utf8");
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${type.length} `, "utf8"),
    type,
    Buffer.from(` ${payload.length} `, "utf8"),
    payload,
  ]);
}

const [envPath, keyPath, ...rest] = process.argv.slice(2);
if (!envPath || !keyPath) {
  console.error("usage: node scripts/verify-dsse.mjs <envelope.json> <public-key.pem> [--fingerprint <sha256>] [--require-anchor]");
  process.exit(2);
}

const envelope = JSON.parse(readFileSync(envPath, "utf8"));
const pem = readFileSync(keyPath, "utf8").trimEnd() + "\n";
const payload = Buffer.from(envelope.payload, "base64");
const message = pae(envelope.payloadType, payload);

let signatureValid = false;
try {
  signatureValid = envelope.signatures.some((s) =>
    verify(null, message, createPublicKey(pem), Buffer.from(s.sig, "base64"))
  );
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
  payloadType: envelope.payloadType,
  payloadSha256: createHash("sha256").update(payload).digest("hex"),
  signatureValid,
  anchor,
  anchorTrusted,
  anchorOk,
  verified: signatureValid && anchorOk,
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.verified ? 0 : 1);
