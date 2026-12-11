/** GET /api/leases — active (and stale, auto-GC'd) capability leases. */
import { listLeases } from "@/lib/forge";
import { handleError, ok, requireAccount } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? "active";
    return ok({ leases: await listLeases(ownerId, status) });
  } catch (e) {
    return handleError(e);
  }
}
