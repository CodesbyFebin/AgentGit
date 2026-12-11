/** GET /api/tasks/:id — task, its leases and its submissions. */
import { getTask } from "@/lib/forge";
import { handleError, num, ok, requireAccount } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const ownerId = await requireAccount(req, "tasks:read");
    const { id } = await params;
    const task = await getTask(ownerId, num(id, -1));
    return ok({ task });
  } catch (e) {
    return handleError(e);
  }
}
