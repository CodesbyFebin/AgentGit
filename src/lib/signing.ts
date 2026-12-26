/**
 * Receipt v2 — SHA-256 leaf + Ed25519 signature.
 *
 * v1 receipts stay exactly as they were (XXH64 leaf + HMAC) and keep verifying;
 * every new receipt also carries a v2 body: a SHA-256 leaf over the canonical
 * body, chained to the previous v2 leaf, signed with the account's Ed25519 key.
 * A v1 hash is not collision-resistant and an HMAC needs the shared secret, so
 * neither can be checked by a third party; the v2 signature can.
 *
 *   v2 body := canonical JSON of
 *     { schema, chain, commit, task_spec_hash, code_hash, output_hash,
 *       model, timestamp, gate_bitmask, prev_sha256 }
 *   leaf    := sha256(utf8(v2 body))
 *   sig     := Ed25519.sign(utf8(v2 body))
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { canonicalJson } from "@/lib/git/receipts";

export const RECEIPT_V2_SCHEMA = "agentgit/receipt.v2";

export interface ReceiptV2Body {
  schema: typeof RECEIPT_V2_SCHEMA;
  chain: string;
  commit: string;
  task_spec_hash: string;
  code_hash: string;
  output_hash: string;
  model: string;
  timestamp: string;
  gate_bitmask: number;
  prev_sha256: string | null;
  /** Signed evidence: the lease fence, gate run and gate policy behind it. */
  fence: number | null;
  gate_run_id: string | null;
  policy_digest: string | null;
}

/** SHA-256 of the public key, the value a trust anchor pins. */
export function keyFingerprint(publicKeyPem: string): string {
  // one canonical form of the PEM so a key file and the stored key agree
  return createHash("sha256").update(`${publicKeyPem.trimEnd()}\n`, "utf8").digest("hex");
}

type Db = Prisma.TransactionClient | typeof import("@/lib/db").db;

/** The account's active Ed25519 key, created on first use. */
export async function signingKeyFor(db: Db, ownerId: string) {
  const existing = await db.signingKey.findFirst({
    where: { ownerId, retiredAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return db.signingKey.create({
    data: {
      ownerId,
      algorithm: "ed25519",
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    },
  });
}

export function v2Body(input: Omit<ReceiptV2Body, "schema">): ReceiptV2Body {
  return { schema: RECEIPT_V2_SCHEMA, ...input };
}

export function v2LeafHex(body: ReceiptV2Body): string {
  return createHash("sha256").update(canonicalJson(body), "utf8").digest("hex");
}

export function signV2(body: ReceiptV2Body, privateKeyPem: string): string {
  return sign(null, Buffer.from(canonicalJson(body), "utf8"), createPrivateKey(privateKeyPem)).toString("base64");
}

export function verifyV2Signature(body: ReceiptV2Body, signature: string, publicKeyPem: string): boolean {
  try {
    return verify(
      null,
      Buffer.from(canonicalJson(body), "utf8"),
      createPublicKey(publicKeyPem),
      Buffer.from(signature, "base64")
    );
  } catch {
    return false;
  }
}
