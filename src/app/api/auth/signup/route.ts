/** POST /api/auth/signup — create the first (owner) account. */
import { consumeRateLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { ensureRepo } from "@/lib/forge";
import { fail, handleError, ok, readJson, str } from "@/lib/api";

export async function POST(req: Request) {
  try {
    await consumeRateLimit("signup:global", 30);
    const body = await readJson(req);
    const email = str(body.email).trim().toLowerCase();
    const password = str(body.password);
    const name = str(body.name).trim() || null;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("invalid_email", 400);
    if (email.length > 254 || password.length > 1024 || (name?.length ?? 0) > 100) return fail("input_too_large", 413);
    if (password.length < 8) return fail("weak_password", 400, { minLength: 8 });
    const exists = await db.user.findUnique({ where: { email } });
    if (exists) return fail("email_taken", 409);
    const passwordHash = await hashPassword(password);
    const user = await db.$transaction(async (tx) => {
      const count = await tx.user.count();
      return tx.user.create({
        data: { email, name, passwordHash, role: count === 0 ? "owner" : "member" },
      });
    });
    await ensureRepo({ ownerId: user.id, slug: "agentgit", name: "agentgit" });
    await createSession(user.id);
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (e) {
    return handleError(e);
  }
}
