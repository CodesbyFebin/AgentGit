/** POST /api/auth/logout — drop the session row and the cookie. */
import { destroySession } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";

export async function POST() {
  try {
    await destroySession();
    return ok({ loggedOut: true });
  } catch (e) {
    return handleError(e);
  }
}
