/** POST /api/leases/gc — expire stale leases, reopen their tasks. */
import { expireLeases } from "@/lib/forge";
import { handleError, ok, requireSession } from "@/lib/api";

export async function POST(req: Request) {
  try {
    const { id: ownerId } = await requireSession(req);
    return ok(await expireLeases(ownerId));
  } catch (e) {
    return handleError(e);
  }
}
