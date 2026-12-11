/** GET /api/leases — active (and stale, auto-GC'd) capability leases. */
import { listLeases } from "@/lib/forge";
import { handleError, ok, requirePrincipal } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? "active";
    return ok({ leases: await listLeases(status) });
  } catch (e) {
    return handleError(e);
  }
}
