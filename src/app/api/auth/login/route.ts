/** POST /api/auth/login — password login, sets the session cookie. */
import { ensureRepo } from "@/lib/forge";
import { consumeRateLimit, loginBucket } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { createSession, verifyPassword } from "@/lib/auth";
import { fail, handleError, ok, readJson, str } from "@/lib/api";

export async function POST(req: Request) {
  try {
    await consumeRateLimit("login:global", 300);
    const body = await readJson(req);
    const email = str(body.email).trim().toLowerCase();
    const password = str(body.password);
    if (email.length > 254 || password.length > 1024) return fail("invalid_credentials", 401);
    await consumeRateLimit(`login:account:${loginBucket(email)}`, 10);
    const user = await db.user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return fail("invalid_credentials", 401);
    }
    await ensureRepo({ ownerId: user.id, slug: "agentgit", name: "agentgit" });
    await createSession(user.id);
    return ok({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  } catch (e) {
    return handleError(e);
  }
}
