/** GET /api/tasks · POST /api/tasks — the intent queue. */
import { createTask, listTasks } from "@/lib/forge";
import { handleError, num, ok, readJson, requirePrincipal, str } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requirePrincipal(req, "tasks:read");
    const url = new URL(req.url);
    const tasks = await listTasks({
      status: url.searchParams.get("status") ?? undefined,
      repoId: url.searchParams.get("repoId") ?? undefined,
      agentId: url.searchParams.get("agentId") ?? undefined,
      limit: num(url.searchParams.get("limit"), 100),
    });
    return ok({ tasks });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const principal = await requirePrincipal(req, "tasks:write");
    const body = await readJson(req);
    const task = await createTask({
      repoId: str(body.repoId) || undefined,
      repoSlug: str(body.repoSlug) || undefined,
      title: str(body.title),
      spec: str(body.spec),
      scope: str(body.scope),
      priority: num(body.priority, 2),
      reward: num(body.reward, 0),
      createdById: principal.kind === "session" ? principal.user.id : principal.userId,
    });
    return ok({ task });
  } catch (e) {
    return handleError(e);
  }
}
