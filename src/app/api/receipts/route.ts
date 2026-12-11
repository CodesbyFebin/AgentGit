/** GET /api/receipts — the hash-chained receipt set + Merkle root. */
import { getChain } from "@/lib/server-receipts";
import { handleError, ok, requirePrincipal } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    return ok({ ...(await getChain()) });
  } catch (e) {
    return handleError(e);
  }
}
