/** DELETE /api/keys/:id — revoke a key (kept for audit, never deleted). */
import { db } from "@/lib/db";
import { fail, handleError, ok, requirePrincipal } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    await requirePrincipal(req, "tasks:write");
    const { id } = await params;
    const key = await db.apiKey.findUnique({ where: { id } });
    if (!key) return fail("key_not_found", 404);
    if (key.revokedAt) return ok({ alreadyRevoked: true });
    const updated = await db.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    return ok({ revoked: true, id: updated.id });
  } catch (e) {
    return handleError(e);
  }
}
