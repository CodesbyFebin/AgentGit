/** GET /api/stats — dashboard counters + chain integrity. */
import { getStats } from "@/lib/forge";
import { getChain } from "@/lib/server-receipts";
import { handleError, ok, requirePrincipal } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    const [stats, chain] = await Promise.all([getStats(), getChain()]);
    return ok({ stats, rootHex: chain.rootHex, consistent: chain.consistent, receipts: chain.count });
  } catch (e) {
    return handleError(e);
  }
}
