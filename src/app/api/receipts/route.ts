/** GET /api/receipts — the hash-chained receipt set + Merkle root. */
import { getChain } from "@/lib/server-receipts";
import { handleError, ok, requireAccount } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    return ok({ ...(await getChain(ownerId)) });
  } catch (e) {
    return handleError(e);
  }
}
