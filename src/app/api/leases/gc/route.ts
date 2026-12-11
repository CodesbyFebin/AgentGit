/** POST /api/leases/gc — expire stale leases, reopen their tasks. */
import { expireLeases } from "@/lib/forge";
import { handleError, ok, requirePrincipal } from "@/lib/api";

export async function POST(req: Request) {
  try {
    await requirePrincipal(req, "leases:write");
    return ok(await expireLeases());
  } catch (e) {
    return handleError(e);
  }
}
