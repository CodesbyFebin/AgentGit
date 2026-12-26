/** GET /api/receipts/:id/attestation — a DSSE envelope over the receipt's v2 body. */
import { db } from "@/lib/db";
import { canonicalJson } from "@/lib/git/receipts";
import { DSSE_RECEIPT_PAYLOAD_TYPE, signDsse } from "@/lib/dsse";
import { keyFingerprint, v2Body } from "@/lib/signing";
import { fail, handleError, ok, requireAccount } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    const { id } = await params;
    const row = await db.receipt.findFirst({
      where: { chainKey: ownerId, ...( /^[0-9a-f]{16}$/.test(id) ? { leaf: id } : { id: Number(id) || -1 }) },
    });
    if (!row) return fail("receipt_not_found", 404);
    if (row.version < 2 || !row.signerKeyId) return fail("receipt_v2_required", 409);
    const signer = await db.signingKey.findUnique({ where: { id: row.signerKeyId } });
    if (!signer || signer.ownerId !== ownerId) return fail("signer_not_trusted", 409);
    if (signer.revokedAt) return fail("signer_revoked", 409);

    const body = v2Body({
      chain: row.chainKey ?? "",
      commit: row.commit,
      task_spec_hash: row.taskSpecHash,
      code_hash: row.codeHash,
      output_hash: row.outputHash,
      model: row.model,
      timestamp: row.timestamp.toString(),
      gate_bitmask: row.gateBitmask,
      prev_sha256: row.prevSha256,
      fence: row.fence ?? null,
      gate_run_id: row.gateRunId ?? null,
      policy_digest: row.policyDigest ?? null,
    });
    const envelope = signDsse(
      DSSE_RECEIPT_PAYLOAD_TYPE,
      Buffer.from(canonicalJson(body), "utf8"),
      signer.privateKeyPem,
      keyFingerprint(signer.publicKeyPem)
    );
    return ok({ envelope, fingerprint: keyFingerprint(signer.publicKeyPem) });
  } catch (e) {
    return handleError(e);
  }
}
