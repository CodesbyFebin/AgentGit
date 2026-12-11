/** GET /api/audit — recent security-relevant events. */
import { recentAudit } from "@/lib/audit";
import { handleError, num, ok, requirePrincipal } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "repo:read");
    const limit = num(new URL(req.url).searchParams.get("limit"), 100);
    return ok({ events: await recentAudit(Math.min(500, Math.max(1, limit))) });
  } catch (e) {
    return handleError(e);
  }
}
