/** POST /api/auth/login — password login, sets the session cookie. */
import { db } from "@/lib/db";
import { createSession, verifyPassword } from "@/lib/auth";
import { fail, handleError, ok, readJson, str } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const email = str(body.email).trim().toLowerCase();
    const password = str(body.password);
    const user = await db.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return fail("invalid_credentials", 401);
    }
    await createSession(user.id);
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (e) {
    return handleError(e);
  }
}
