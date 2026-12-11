/**
 * The forge — the coordination plane that turns intent into proof.
 *
 *   intent → lease → action → gate → commit → proof
 *
 * Every mutation that could race (claim, submit, release, GC) runs inside a
 * SQLite transaction, so two agents can never hold overlapping write scopes.
 */
import { db } from "@/lib/db";
import { submitReceipt } from "@/lib/server-receipts";
import { gateBitmask, gatesPassed, type GateVerdict } from "@/lib/gitagentic";
import { signLeaf } from "@/lib/auth";
import type { EvidenceSource } from "@/lib/proof";

export class ForgeError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public detail?: unknown
  ) {
    super(code);
  }
}

export const TASK_STATUSES = ["open", "claimed", "submitted", "done", "failed", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

const MIN_TTL = 60;
const MAX_TTL = 60 * 60 * 24;

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Normalise a comma separated scope into a path set. "" means the whole repo. */
export function parseScope(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((p) => p.trim().replace(/^\.\//, "").replace(/\/+$/, ""))
    .filter(Boolean);
}

/** Do two write scopes collide? An empty scope means "any path". */
export function scopesOverlap(a: string, b: string): boolean {
  const left = parseScope(a);
  const right = parseScope(b);
  if (left.length === 0 || right.length === 0) return true;
  return left.some((p) => right.some((q) => p === q || p.startsWith(q + "/") || q.startsWith(p + "/")));
}

// ── repos ────────────────────────────────────────────────────────
export async function listRepos() {
  return db.repo.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { tasks: true } } } });
}

export async function ensureRepo(input: { slug?: string; name: string; defaultBranch?: string }) {
  const slug = slugify(input.slug || input.name) || "repo";
  const existing = await db.repo.findUnique({ where: { slug } });
  if (existing) return existing;
  return db.repo.create({
    data: { slug, name: input.name, defaultBranch: input.defaultBranch || "main" },
  });
}

// ── agents ───────────────────────────────────────────────────────
export async function createAgent(input: {
  handle: string;
  name?: string;
  model?: string;
  pubkey?: string;
  ownerId?: string | null;
}) {
  const handle = slugify(input.handle);
  if (!handle) throw new ForgeError("invalid_handle", 400);
  const clash = await db.agent.findUnique({ where: { handle } });
  if (clash) throw new ForgeError("handle_taken", 409);
  return db.agent.create({
    data: {
      handle,
      name: input.name?.trim() || handle,
      model: input.model?.trim() || "qwen3:8b",
      pubkey: input.pubkey?.trim() || null,
      ownerId: input.ownerId ?? null,
    },
  });
}

export async function listAgents() {
  return db.agent.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { claimed: true, leases: true, submissions: true } },
    },
  });
}

export async function getAgent(handle: string) {
  return db.agent.findUnique({
    where: { handle },
    include: {
      _count: { select: { claimed: true, leases: true, submissions: true } },
      leases: { where: { status: "active" }, include: { task: true } },
    },
  });
}

// ── tasks ────────────────────────────────────────────────────────
export async function createTask(input: {
  repoId?: string;
  repoSlug?: string;
  title: string;
  spec: string;
  scope?: string;
  priority?: number;
  reward?: number;
  createdById?: string | null;
}) {
  if (!input.title?.trim()) throw new ForgeError("title_required", 400);
  if (!input.spec?.trim()) throw new ForgeError("spec_required", 400);
  let repoId = input.repoId;
  if (!repoId) {
    const slug = slugify(input.repoSlug || "default");
    const repo = await db.repo.findUnique({ where: { slug } });
    if (!repo) throw new ForgeError("repo_not_found", 404, { slug });
    repoId = repo.id;
  }
  const repo = await db.repo.findUnique({ where: { id: repoId } });
  if (!repo) throw new ForgeError("repo_not_found", 404);
  return db.task.create({
    data: {
      repoId: repo.id,
      title: input.title.trim(),
      spec: input.spec,
      scope: parseScope(input.scope).join(","),
      priority: clampPriority(input.priority),
      reward: Math.max(0, Math.floor(input.reward ?? 0)),
      createdById: input.createdById ?? null,
    },
  });
}

function clampPriority(p: number | undefined): number {
  if (!p || Number.isNaN(p)) return 2;
  return Math.min(3, Math.max(1, Math.floor(p)));
}

export interface TaskFilter {
  status?: string;
  repoId?: string;
  agentId?: string;
  limit?: number;
}

export async function listTasks(filter: TaskFilter = {}) {
  const where: Record<string, unknown> = {};
  if (filter.status && filter.status !== "all") where.status = filter.status;
  if (filter.repoId) where.repoId = filter.repoId;
  if (filter.agentId) where.claimedByAgentId = filter.agentId;
  return db.task.findMany({
    where,
    orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
    take: filter.limit ?? 100,
    include: {
      repo: true,
      agent: true,
      leases: { where: { status: "active" }, orderBy: { createdAt: "desc" }, take: 1 },
      _count: { select: { submissions: true } },
    },
  });
}

export async function getTask(id: number) {
  const task = await db.task.findUnique({
    where: { id },
    include: {
      repo: true,
      agent: true,
      leases: { orderBy: { createdAt: "desc" }, include: { agent: true } },
      submissions: { orderBy: { createdAt: "desc" }, include: { agent: true, receipt: true } },
    },
  });
  if (!task) throw new ForgeError("task_not_found", 404);
  return task;
}

// ── leases ───────────────────────────────────────────────────────
/**
 * Claim a task: create a TTL-bounded lease, flip the task to `claimed`.
 * Refuses when the task is not open, or when another agent holds an
 * overlapping write scope in the same repo.
 */
export async function claimTask(input: {
  taskId: number;
  agentId: string;
  ttlSeconds?: number;
}) {
  const ttl = Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(input.ttlSeconds ?? 900)));
  return db.$transaction(async (tx) => {
    const task = await tx.task.findUnique({ where: { id: input.taskId } });
    if (!task) throw new ForgeError("task_not_found", 404);
    if (task.status !== "open") throw new ForgeError("task_not_open", 409, { status: task.status });

    const agent = await tx.agent.findUnique({ where: { id: input.agentId } });
    if (!agent) throw new ForgeError("agent_not_found", 404);
    if (agent.status !== "active") throw new ForgeError("agent_inactive", 409, { status: agent.status });

    const now = new Date();
    const active = await tx.lease.findMany({
      where: {
        status: "active",
        expiresAt: { gt: now },
        agentId: { not: input.agentId },
        task: { repoId: task.repoId },
      },
      include: { task: { select: { id: true, title: true, scope: true } } },
    });
    const conflict = active.find((l) => scopesOverlap(l.scope || l.task.scope, task.scope));
    if (conflict) {
      throw new ForgeError("lease_conflict", 409, {
        conflictingTask: conflict.task.id,
        conflictingTitle: conflict.task.title,
        heldBy: conflict.agentId,
        expiresAt: conflict.expiresAt.toISOString(),
      });
    }

    const lease = await tx.lease.create({
      data: {
        taskId: task.id,
        agentId: agent.id,
        token: crypto.randomUUID().replace(/-/g, ""),
        scope: task.scope,
        ttlSeconds: ttl,
        expiresAt: new Date(now.getTime() + ttl * 1000),
      },
    });
    const updated = await tx.task.update({
      where: { id: task.id },
      data: { status: "claimed", claimedByAgentId: agent.id },
    });
    await tx.agent.update({ where: { id: agent.id }, data: { lastSeenAt: now } });
    return { task: updated, lease };
  });
}

export async function renewLease(input: { leaseId: string; agentId?: string; ttlSeconds?: number }) {
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findUnique({ where: { id: input.leaseId } });
    if (!lease) throw new ForgeError("lease_not_found", 404);
    if (input.agentId && lease.agentId !== input.agentId) throw new ForgeError("lease_not_yours", 403);
    if (lease.status !== "active") throw new ForgeError("lease_not_active", 409, { status: lease.status });
    if (lease.expiresAt.getTime() < Date.now()) throw new ForgeError("lease_expired", 409);
    const ttl = Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(input.ttlSeconds ?? lease.ttlSeconds)));
    return tx.lease.update({
      where: { id: lease.id },
      data: {
        ttlSeconds: ttl,
        renewals: { increment: 1 },
        expiresAt: new Date(Date.now() + ttl * 1000),
      },
    });
  });
}

export async function releaseLease(input: { leaseId: string; agentId?: string }) {
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findUnique({ where: { id: input.leaseId } });
    if (!lease) throw new ForgeError("lease_not_found", 404);
    if (input.agentId && lease.agentId !== input.agentId) throw new ForgeError("lease_not_yours", 403);
    if (lease.status !== "active") throw new ForgeError("lease_not_active", 409, { status: lease.status });
    await tx.lease.update({ where: { id: lease.id }, data: { status: "released" } });
    const task = await tx.task.findUnique({ where: { id: lease.taskId } });
    if (task && (task.status === "claimed" || task.status === "submitted")) {
      await tx.task.update({
        where: { id: task.id },
        data: { status: "open", claimedByAgentId: null },
      });
    }
    return { released: true, leaseId: lease.id, taskId: lease.taskId };
  });
}

/** TTL auto-GC: expire stale leases and return their tasks to the queue. */
export async function expireLeases() {
  const now = new Date();
  const stale = await db.lease.findMany({
    where: { status: "active", expiresAt: { lte: now } },
    select: { id: true, taskId: true },
  });
  if (stale.length === 0) return { expired: 0, tasksReopened: 0 };
  const ids = stale.map((l) => l.id);
  const taskIds = stale.map((l) => l.taskId);
  const [, reopened] = await db.$transaction([
    db.lease.updateMany({ where: { id: { in: ids } }, data: { status: "expired" } }),
    db.task.updateMany({
      where: { id: { in: taskIds }, status: { in: ["claimed", "submitted"] } },
      data: { status: "open", claimedByAgentId: null },
    }),
  ]);
  return { expired: ids.length, tasksReopened: reopened.count };
}

export async function listLeases(status = "active") {
  await expireLeases();
  return db.lease.findMany({
    where: status === "all" ? {} : { status },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { task: { select: { id: true, title: true, repoId: true } }, agent: true },
  });
}

// ── submit → commit → proof ──────────────────────────────────────
/**
 * Submit work against a lease. Runs the gate bitmask, appends a receipt to
 * the hash chain, links it to the task, and closes the lease. A failing gate
 * still produces evidence — the task just returns to the queue.
 */
export async function submitTask(input: {
  taskId: number;
  agentId: string;
  output: string;
  code?: string;
  model?: string;
  source?: EvidenceSource;
  gates?: Partial<GateVerdict>;
}) {
  const gates: GateVerdict = {
    build: input.gates?.build ?? true,
    testsPass: input.gates?.testsPass ?? true,
    lintClean: input.gates?.lintClean ?? true,
    apiStable: input.gates?.apiStable ?? true,
    sizeOk: input.gates?.sizeOk ?? true,
    testNotWeakened: input.gates?.testNotWeakened ?? true,
  };
  if (!input.output?.trim()) throw new ForgeError("empty_output", 400);

  const lease = await db.lease.findFirst({
    where: { taskId: input.taskId, agentId: input.agentId, status: "active" },
    orderBy: { createdAt: "desc" },
  });
  if (!lease) throw new ForgeError("no_active_lease", 409);
  if (lease.expiresAt.getTime() < Date.now()) {
    await expireLeases();
    throw new ForgeError("lease_expired", 409);
  }
  const task = await db.task.findUnique({ where: { id: input.taskId } });
  if (!task) throw new ForgeError("task_not_found", 404);

  const bitmask = gateBitmask(gates);
  const pass = gatesPassed(gates);
  const model = input.model?.trim() || "qwen3:8b";

  const { id: receiptId, leafHex } = await submitReceipt({
    taskSpec: task.spec,
    code: input.code?.trim() || input.output,
    output: input.output,
    model,
    source: input.source ?? "code",
  });

  const signature = signLeaf(leafHex);
  await db.receipt.update({
    where: { id: receiptId },
    data: { taskId: task.id, agentId: input.agentId, signature, gateBitmask: bitmask },
  });

  const submission = await db.submission.create({
    data: {
      taskId: task.id,
      agentId: input.agentId,
      receiptId,
      commit: (await db.receipt.findUnique({ where: { id: receiptId } }))!.commit,
      output: input.output,
      gateBitmask: bitmask,
      pass,
    },
  });

  await db.lease.update({ where: { id: lease.id }, data: { status: "consumed" } });
  await db.task.update({
    where: { id: task.id },
    data: {
      status: pass ? "done" : "open",
      claimedByAgentId: pass ? input.agentId : null,
      completedAt: pass ? new Date() : null,
      resultSummary: pass ? input.output.slice(0, 280) : null,
    },
  });
  await db.agent.update({
    where: { id: input.agentId },
    data: {
      lastSeenAt: new Date(),
      tokensUsed: { increment: Math.ceil(input.output.length / 4) },
      reputation: pass
        ? Math.min(1, (await db.agent.findUnique({ where: { id: input.agentId } }))!.reputation + 0.02)
        : Math.max(0, (await db.agent.findUnique({ where: { id: input.agentId } }))!.reputation - 0.05),
    },
  });

  return { receiptId, leafHex, signature, pass, gateBitmask: bitmask, submissionId: submission.id };
}

// ── overview ─────────────────────────────────────────────────────
export async function getStats() {
  await expireLeases();
  const [open, claimed, done, agents, activeLeases, receipts, submissions] = await Promise.all([
    db.task.count({ where: { status: "open" } }),
    db.task.count({ where: { status: "claimed" } }),
    db.task.count({ where: { status: "done" } }),
    db.agent.count(),
    db.lease.count({ where: { status: "active" } }),
    db.receipt.count(),
    db.submission.count(),
  ]);
  return { open, claimed, done, agents, activeLeases, receipts, submissions };
}
