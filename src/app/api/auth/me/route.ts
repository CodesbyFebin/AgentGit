/** GET /api/auth/me — the signed-in human, if any. */
import { getCurrentUser } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return ok({ user });
  } catch (e) {
    return handleError(e);
  }
}
