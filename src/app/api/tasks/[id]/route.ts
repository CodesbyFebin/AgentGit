/** GET /api/tasks/:id — task, its leases and its submissions. */
import { getTask } from "@/lib/forge";
import { handleError, num, ok, requirePrincipal } from "@/lib/api";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    await requirePrincipal(req, "tasks:read");
    const { id } = await params;
    const task = await getTask(num(id, NaN));
    return ok({ task });
  } catch (e) {
    return handleError(e);
  }
}
