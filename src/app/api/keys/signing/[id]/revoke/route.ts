/** POST /api/keys/signing/:id/revoke — a compromised key stops verifying. */
import { db } from "@/lib/db";
import { keyFingerprint } from "@/lib/signing";
import { fail, handleError, ok, requireSession } from "@/lib/api";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: ownerId } = await requireSession(req);
    const { id } = await params;
    const key = await db.signingKey.findFirst({ where: { id, ownerId } });
    if (!key) return fail("signing_key_not_found", 404);
    const updated = await db.signingKey.update({
      where: { id: key.id },
      data: { revokedAt: key.revokedAt ?? new Date(), retiredAt: key.retiredAt ?? new Date() },
    });
    return ok({
      key: {
        id: updated.id,
        fingerprint: keyFingerprint(updated.publicKeyPem),
        revokedAt: updated.revokedAt,
        retiredAt: updated.retiredAt,
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
