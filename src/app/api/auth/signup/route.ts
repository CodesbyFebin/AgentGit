/** POST /api/auth/signup — create the first (owner) account. */
import { db } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { ensureRepo } from "@/lib/forge";
import { fail, handleError, ok, readJson, str } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const email = str(body.email).trim().toLowerCase();
    const password = str(body.password);
    const name = str(body.name).trim() || null;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("invalid_email", 400);
    if (password.length < 8) return fail("weak_password", 400, { minLength: 8 });
    const exists = await db.user.findUnique({ where: { email } });
    if (exists) return fail("email_taken", 409);
    const count = await db.user.count();
    const user = await db.user.create({
      data: { email, name, passwordHash: hashPassword(password), role: count === 0 ? "owner" : "member" },
    });
    await ensureRepo({ slug: "agentgit", name: "agentgit" });
    await createSession(user.id);
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (e) {
    return handleError(e);
  }
}
