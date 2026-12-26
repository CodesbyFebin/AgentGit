/**
 * GET  /api/keys/signing — the account's Ed25519 signing keys (public halves).
 * POST /api/keys/signing — rotate: retire the active key, mint a new one.
 * Old receipts keep verifying against their retired key; only a revoked key
 * invalidates signatures.
 */
import { db } from "@/lib/db";
import { keyFingerprint, signingKeyFor } from "@/lib/signing";
import { handleError, ok, requireSession } from "@/lib/api";

export const dynamic = "force-dynamic";

type KeyRow = {
  id: string;
  publicKeyPem: string;
  createdAt: Date;
  retiredAt: Date | null;
  revokedAt: Date | null;
};

function view(key: KeyRow) {
  return {
    id: key.id,
    algorithm: "ed25519",
    fingerprint: keyFingerprint(key.publicKeyPem),
    publicKeyPem: key.publicKeyPem,
    createdAt: key.createdAt,
    retiredAt: key.retiredAt,
    revokedAt: key.revokedAt,
    active: !key.retiredAt && !key.revokedAt,
  };
}

export async function GET(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    const keys = await db.signingKey.findMany({ where: { ownerId }, orderBy: { createdAt: "desc" } });
    return ok({ keys: keys.map(view) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    await db.$transaction(async (tx) => {
      await tx.signingKey.updateMany({
        where: { ownerId, retiredAt: null, revokedAt: null },
        data: { retiredAt: new Date() },
      });
      await signingKeyFor(tx, ownerId);
    });
    const keys = await db.signingKey.findMany({ where: { ownerId }, orderBy: { createdAt: "desc" } });
    return ok({ keys: keys.map(view) });
  } catch (e) {
    return handleError(e);
  }
}
