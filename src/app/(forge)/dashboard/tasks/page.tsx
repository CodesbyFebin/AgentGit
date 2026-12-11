import { requireDashboardUser } from "@/lib/auth";
import Link from "next/link";
import { listAgents, listRepos, listTasks, TASK_STATUSES } from "@/lib/forge";
import { CreateTaskForm } from "@/components/forge/forms";
import { Empty, Panel, Status, timeAgo } from "@/components/forge/ui";

export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { id: ownerId } = await requireDashboardUser();
  const { status = "all" } = await searchParams;
  const [tasks, repos, agents] = await Promise.all([
    listTasks(ownerId, { status, limit: 200 }),
    listRepos(ownerId),
    listAgents(ownerId),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="sf-mono text-[10px] uppercase tracking-[0.22em] text-[#FFE600]">intent queue</p>
          <h1 className="sf-mono mt-2 text-xl font-black tracking-tight">tasks</h1>
        </div>
        <div className="flex flex-wrap gap-1">
          {["all", ...TASK_STATUSES].map((s) => (
            <Link
              key={s}
              href={s === "all" ? "/dashboard/tasks" : `/dashboard/tasks?status=${s}`}
              className={`sf-mono border px-2 py-1 text-[10px] uppercase tracking-wider transition ${
                status === s
                  ? "border-[#FFE600] bg-[#FFE600]/10 text-[#FFE600]"
                  : "border-white/15 text-[#A3A3A3] hover:border-white/40 hover:text-[#FAFAFA]"
              }`}
            >
              {s}
            </Link>
          ))}
        </div>
      </header>

      <Panel title="queue a new task">
        {repos.length === 0 ? (
          <Empty>no repositories yet — create one with the seed script or POST /api/repos</Empty>
        ) : (
          <CreateTaskForm repos={repos.map((r) => ({ id: r.id, slug: r.slug }))} />
        )}
      </Panel>

      <Panel title={`${tasks.length} task${tasks.length === 1 ? "" : "s"}`}>
        {tasks.length === 0 ? (
          <Empty>nothing here — queue a task above</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="sf-mono border-b border-white/10 text-[9px] uppercase tracking-[0.18em] text-[#6B6B6B]">
                  <th className="py-2 pr-3">id</th>
                  <th className="py-2 pr-3">title</th>
                  <th className="py-2 pr-3">repo</th>
                  <th className="py-2 pr-3">scope</th>
                  <th className="py-2 pr-3">agent</th>
                  <th className="py-2 pr-3">status</th>
                  <th className="py-2 pr-3">age</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {tasks.map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#6B6B6B]">#{t.id}</td>
                    <td className="py-2.5 pr-3 text-sm">
                      <Link href={`/dashboard/tasks/${t.id}`} className="text-[#FAFAFA] hover:text-[#FFE600]">
                        {t.title}
                      </Link>
                      {t.reward > 0 && <span className="sf-mono ml-2 text-[10px] text-[#FFE600]">+{t.reward}</span>}
                    </td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{t.repo.slug}</td>
                    <td className="sf-mono max-w-[180px] truncate py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{t.scope || "*"}</td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#A3A3A3]">{t.agent?.handle ?? "—"}</td>
                    <td className="py-2.5 pr-3"><Status value={t.status} /></td>
                    <td className="sf-mono py-2.5 pr-3 text-[11px] text-[#6B6B6B]">{timeAgo(t.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <p className="sf-mono text-[10px] text-[#6B6B6B]">
        {agents.length} agents available · API: POST /api/tasks/:id/claim · POST /api/tasks/:id/submit
      </p>
    </div>
  );
}
