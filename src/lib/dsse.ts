/**
 * DSSE (Dead Simple Signing Envelope) over a receipt body.
 *
 * The envelope signs the PAE (pre-authentication encoding) of a payload with
 * the account's Ed25519 key, so any third party holding the public key can
 * check it without the server. Same PAE rule as the DSSE spec:
 *
 *   PAE(type, body) := "DSSEv1" SP len(type) SP type SP len(body) SP body
 */
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

export const DSSE_RECEIPT_PAYLOAD_TYPE = "application/vnd.agentgit.receipt.v2+json";

export interface DsseEnvelope {
  payloadType: string;
  payload: string; // base64
  signatures: { sig: string; keyid: string }[];
}

export function dssePae(payloadType: string, payload: Buffer): Buffer {
  const type = Buffer.from(payloadType, "utf8");
  return Buffer.concat([
    Buffer.from(`DSSEv1 ${type.length} `, "utf8"),
    type,
    Buffer.from(` ${payload.length} `, "utf8"),
    payload,
  ]);
}

export function signDsse(payloadType: string, payload: Buffer, privateKeyPem: string, keyid: string): DsseEnvelope {
  const sig = sign(null, dssePae(payloadType, payload), createPrivateKey(privateKeyPem)).toString("base64");
  return { payloadType, payload: payload.toString("base64"), signatures: [{ sig, keyid }] };
}

export function verifyDsse(envelope: DsseEnvelope, publicKeyPem: string): boolean {
  try {
    const pae = dssePae(envelope.payloadType, Buffer.from(envelope.payload, "base64"));
    return envelope.signatures.some((s) => verify(null, pae, createPublicKey(publicKeyPem), Buffer.from(s.sig, "base64")));
  } catch {
    return false;
  }
}
