/**
 * The forge — the coordination plane that turns intent into proof.
 *
 *   intent → lease → action → gate → commit → proof
 *
 * Every mutation that could race (claim, submit, release, GC) runs inside a
 * SQLite transaction, so two agents can never hold overlapping write scopes.
 */
import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { submitReceipt } from "@/lib/server-receipts";
import { gateBitmask, gatesPassed, type GateVerdict } from "@/lib/gitagentic";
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

/**
 * Canonicalise one scope path: forward slashes, no leading or trailing
 * separators, no `.` segments, no duplicate separators. A `..` segment is
 * refused — it would let a path escape its declared scope.
 */
function canonicalScopePath(raw: string): string {
  // NFC so that two spellings of the same Unicode path cannot slip past the
  // overlap check; control characters and NUL are never a valid path.
  const normalized = raw.trim().normalize("NFC").replace(/\\/g, "/");
  if (/[\u0000-\u001f\u007f]/.test(normalized)) throw new ForgeError("invalid_scope", 400, { reason: "control_character" });
  const segments: string[] = [];
  for (const segment of normalized.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") throw new ForgeError("invalid_scope", 400, { segment });
    segments.push(segment);
  }
  return segments.join("/");
}

/** Normalise a comma separated scope into a path set. "" means the whole repo. */
export function parseScope(raw: string | null | undefined): string[] {
  const paths = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const canonical = canonicalScopePath(part);
    if (canonical) paths.add(canonical);
  }
  return [...paths];
}

/** Stored scopes are read back through the same normaliser; anything that
 *  cannot be canonicalised is treated as the whole repo (the strictest case). */
function scopeSet(raw: string | null | undefined): string[] {
  try {
    return parseScope(raw);
  } catch {
    return [];
  }
}

/** Do two write scopes collide? An empty scope means "any path". */
export function scopesOverlap(a: string, b: string): boolean {
  const left = scopeSet(a);
  const right = scopeSet(b);
  if (left.length === 0 || right.length === 0) return true;
  return left.some((p) => right.some((q) => p === q || p.startsWith(q + "/") || q.startsWith(p + "/")));
}

/** Constant-time comparison for lease fencing tokens. */
function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

// ── repos ────────────────────────────────────────────────────────
export async function listRepos(ownerId: string) {
  return db.repo.findMany({ where: { ownerId }, orderBy: { createdAt: "asc" }, include: { _count: { select: { tasks: true } } } });
}

export async function ensureRepo(input: { ownerId: string; slug?: string; name: string; defaultBranch?: string }) {
  const slug = slugify(input.slug || input.name) || "repo";
  return db.repo.upsert({
    where: { ownerId_slug: { ownerId: input.ownerId, slug } },
    update: {},
    create: { ownerId: input.ownerId, slug, name: input.name, defaultBranch: input.defaultBranch || "main" },
  });
}

// ── agents ───────────────────────────────────────────────────────
export async function createAgent(input: {
  handle: string;
  name?: string;
  model?: string;
  pubkey?: string;
  ownerId: string;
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
      ownerId: input.ownerId,
    },
  });
}

export async function listAgents(ownerId: string) {
  return db.agent.findMany({
    where: { ownerId },
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { claimed: true, leases: true, submissions: true } },
    },
  });
}

export async function getAgent(ownerId: string, handle: string) {
  return db.agent.findUnique({
    where: { handle, ownerId },
    include: {
      _count: { select: { claimed: true, leases: true, submissions: true } },
      leases: { where: { status: "active", task: { repo: { ownerId } } }, include: { task: true } },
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
  ownerId: string;
}) {
  if (!input.title?.trim()) throw new ForgeError("title_required", 400);
  if (!input.spec?.trim()) throw new ForgeError("spec_required", 400);
  const repo = await db.repo.findFirst({
    where: {
      ownerId: input.ownerId,
      ...(input.repoId ? { id: input.repoId } : { slug: slugify(input.repoSlug || "agentgit") }),
    },
  });
  if (!repo) throw new ForgeError("repo_not_found", 404);
  return db.task.create({
    data: {
      repoId: repo.id,
      title: input.title.trim(),
      spec: input.spec,
      scope: parseScope(input.scope).join(","),
      priority: clampPriority(input.priority),
      reward: Math.max(0, Math.floor(input.reward ?? 0)),
      createdById: input.ownerId,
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

export async function listTasks(ownerId: string, filter: TaskFilter = {}) {
  const where: Record<string, unknown> = { repo: { ownerId } };
  if (filter.status && filter.status !== "all") where.status = filter.status;
  if (filter.repoId) where.repoId = filter.repoId;
  if (filter.agentId) where.claimedByAgentId = filter.agentId;
  return db.task.findMany({
    where,
    orderBy: [{ priority: "asc" }, { createdAt: "desc" }],
    take: Math.min(200, Math.max(1, Math.trunc(filter.limit ?? 100))),
    include: {
      repo: true,
      agent: true,
      leases: { where: { status: "active" }, orderBy: { createdAt: "desc" }, take: 1 },
      _count: { select: { submissions: true } },
    },
  });
}

export async function getTask(ownerId: string, id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new ForgeError("task_not_found", 404);
  const task = await db.task.findFirst({
    where: { id, repo: { ownerId } },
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
 * overlapping write scope in the same repo. This also applies to the same agent.
 */
export async function claimTask(input: {
  ownerId: string;
  taskId: number;
  agentId: string;
  ttlSeconds?: number;
}) {
  const ttl = Math.min(MAX_TTL, Math.max(MIN_TTL, Math.floor(input.ttlSeconds ?? 900)));
  return db.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: input.taskId, repo: { ownerId: input.ownerId } } });
    if (!task) throw new ForgeError("task_not_found", 404);
    if (task.status !== "open") throw new ForgeError("task_not_open", 409, { status: task.status });

    const agent = await tx.agent.findUnique({ where: { id: input.agentId, ownerId: input.ownerId } });
    if (!agent) throw new ForgeError("agent_not_found", 404);
    if (agent.status !== "active") throw new ForgeError("agent_inactive", 409, { status: agent.status });

    const now = new Date();
    const active = await tx.lease.findMany({
      where: {
        status: "active",
        expiresAt: { gt: now },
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

    // Monotonic fence per task: every new lease is strictly newer than the
    // last one, so a stale holder can never present an older fence.
    const previous = await tx.lease.aggregate({ where: { taskId: task.id }, _max: { fence: true } });
    const lease = await tx.lease.create({
      data: {
        taskId: task.id,
        agentId: agent.id,
        token: crypto.randomUUID().replace(/-/g, ""),
        fence: (previous._max.fence ?? 0) + 1,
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

export async function renewLease(input: { ownerId: string; leaseId: string; agentId?: string; ttlSeconds?: number; leaseToken: string }) {
  if (!input.leaseToken?.trim()) throw new ForgeError("lease_token_required", 400);
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findFirst({ where: { id: input.leaseId, task: { repo: { ownerId: input.ownerId } } } });
    if (!lease) throw new ForgeError("lease_not_found", 404);
    if (input.agentId && lease.agentId !== input.agentId) throw new ForgeError("lease_not_yours", 403);
    if (!tokensMatch(lease.token, input.leaseToken.trim())) throw new ForgeError("lease_token_invalid", 409);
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

export async function releaseLease(input: { ownerId: string; leaseId: string; agentId?: string; leaseToken: string }) {
  if (!input.leaseToken?.trim()) throw new ForgeError("lease_token_required", 400);
  return db.$transaction(async (tx) => {
    const lease = await tx.lease.findFirst({ where: { id: input.leaseId, task: { repo: { ownerId: input.ownerId } } } });
    if (!lease) throw new ForgeError("lease_not_found", 404);
    if (input.agentId && lease.agentId !== input.agentId) throw new ForgeError("lease_not_yours", 403);
    if (!tokensMatch(lease.token, input.leaseToken.trim())) throw new ForgeError("lease_token_invalid", 409);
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
export async function expireLeases(ownerId: string) {
  return db.$transaction(async (tx) => {
    const now = new Date();
    const where = { status: "active", expiresAt: { lte: now }, task: { repo: { ownerId } } };
    const stale = await tx.lease.findMany({ where, select: { taskId: true } });
    if (!stale.length) return { expired: 0, tasksReopened: 0 };
    const expired = await tx.lease.updateMany({ where, data: { status: "expired" } });
    const reopened = await tx.task.updateMany({
      where: { id: { in: stale.map((lease) => lease.taskId) }, status: { in: ["claimed", "submitted"] } },
      data: { status: "open", claimedByAgentId: null },
    });
    return { expired: expired.count, tasksReopened: reopened.count };
  });
}

export async function listLeases(ownerId: string, status = "active") {
  await expireLeases(ownerId);
  return db.lease.findMany({
    where: { task: { repo: { ownerId } }, status: status === "all" ? undefined : status },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { task: { select: { id: true, title: true, repoId: true } }, agent: true },
  });
}

// ── submit → commit → proof ──────────────────────────────────────
/**
 * Submit work against a lease. The caller must present the fencing token it
 * was given when the lease was claimed: a stale worker holding an older lease
 * for the same agent identity can no longer submit against the current one.
 * Runs the gate bitmask, appends a receipt to the hash chain, links it to the
 * task, and closes the lease. A failing gate still produces evidence — the
 * task just returns to the queue.
 */
export async function submitTask(input: {
  ownerId: string;
  taskId: number;
  agentId: string;
  leaseToken: string;
  /** A server-executed gate run for the submitted commit. Required: a task is
   *  only completed on a verdict the server produced itself. */
  gateRunId?: string;
  commit?: string;
  output: string;
  code?: string;
  model?: string;
  source?: EvidenceSource;
  gates?: Partial<GateVerdict>;
}) {
  if (!input.output?.trim()) throw new ForgeError("empty_output", 400);
  const leaseToken = (input.leaseToken ?? "").trim();
  if (!leaseToken) throw new ForgeError("lease_token_required", 400);

  return db.$transaction(async (tx) => {
    const task = await tx.task.findFirst({ where: { id: input.taskId, repo: { ownerId: input.ownerId } } });
    if (!task) throw new ForgeError("task_not_found", 404);
    // the single active lease for the task, whoever holds it
    const lease = await tx.lease.findFirst({
      where: { taskId: task.id, status: "active" },
      orderBy: { createdAt: "desc" },
    });
    if (!lease) throw new ForgeError("no_active_lease", 409);
    if (lease.agentId !== input.agentId) throw new ForgeError("lease_not_yours", 403);
    if (!tokensMatch(lease.token, leaseToken)) throw new ForgeError("lease_token_invalid", 409);
    if (lease.expiresAt.getTime() <= Date.now()) throw new ForgeError("lease_expired", 409);
    // Independent gates. The build/test/lint verdict comes from the gate run
    // the server executed for the submitted commit — never from the request.
    // The remaining three bits (api stability, size, test weakening) are still
    // declared by the agent, but they only count when the server run passed.
    const gateRunId = (input.gateRunId ?? "").trim();
    if (!gateRunId) throw new ForgeError("gate_run_required", 409);
    const gateRun = await tx.gateRun.findUnique({ where: { id: gateRunId } });
    if (!gateRun) throw new ForgeError("gate_run_not_found", 404);
    const gateRepo = await tx.gitRepo.findUnique({ where: { id: gateRun.repoId } });
    if (!gateRepo || gateRepo.createdById !== input.ownerId) throw new ForgeError("gate_run_not_yours", 403);
    const claimedCommit = (input.commit ?? "").trim();
    if (claimedCommit && claimedCommit !== gateRun.commit) {
      throw new ForgeError("gate_commit_mismatch", 409, { claimed: claimedCommit, ran: gateRun.commit });
    }
    const verified = gateRun.status === "passed";
    const gates: GateVerdict = {
      build: gateRun.build,
      testsPass: gateRun.testsPass,
      lintClean: gateRun.lintClean,
      apiStable: verified && input.gates?.apiStable === true,
      sizeOk: verified && input.gates?.sizeOk === true,
      testNotWeakened: verified && input.gates?.testNotWeakened === true,
    };
    const bitmask = gateBitmask(gates);
    const pass = gatesPassed(gates);
    const { id: receiptId, leafHex, receipt, signature } = await submitReceipt({
      chainKey: input.ownerId,
      taskId: task.id,
      agentId: input.agentId,
      taskSpec: task.spec,
      code: input.code?.trim() || input.output,
      output: input.output,
      model: input.model?.trim(),
      source: input.source,
      gates,
      fence: lease.fence,
      gateRunId: gateRun.id,
      policyDigest: gateRun.configDigest,
    }, tx);

    const submission = await tx.submission.create({
      data: {
        taskId: task.id, agentId: input.agentId, receiptId, commit: receipt.commit,
        output: input.output, gateBitmask: bitmask, pass,
      },
    });
    await tx.lease.update({ where: { id: lease.id }, data: { status: "consumed" } });
    await tx.task.update({
      where: { id: task.id },
      data: {
        status: pass ? "done" : "open",
        claimedByAgentId: pass ? input.agentId : null,
        completedAt: pass ? new Date() : null,
        resultSummary: pass ? input.output.slice(0, 280) : null,
      },
    });
    const agent = await tx.agent.findUniqueOrThrow({ where: { id: input.agentId, ownerId: input.ownerId } });
    await tx.agent.update({
      where: { id: agent.id },
      data: {
        lastSeenAt: new Date(),
        tokensUsed: { increment: Math.ceil(input.output.length / 4) },
        reputation: pass ? Math.min(1, agent.reputation + 0.02) : Math.max(0, agent.reputation - 0.05),
      },
    });

    return { receiptId, leafHex, signature, pass, gateBitmask: bitmask, submissionId: submission.id, gateRunId: gateRun.id };
  });
}

// ── overview ─────────────────────────────────────────────────────
export async function getStats(ownerId: string) {
  await expireLeases(ownerId);
  const task = { repo: { ownerId } };
  const [open, claimed, done, agents, activeLeases, receipts, submissions] = await Promise.all([
    db.task.count({ where: { ...task, status: "open" } }),
    db.task.count({ where: { ...task, status: "claimed" } }),
    db.task.count({ where: { ...task, status: "done" } }),
    db.agent.count({ where: { ownerId } }),
    db.lease.count({ where: { task, status: "active" } }),
    db.receipt.count({ where: { chainKey: ownerId } }),
    db.submission.count({ where: { task } }),
  ]);
  return { open, claimed, done, agents, activeLeases, receipts, submissions };
}
