/**
 * Seed the forge: an owner account, a repo, agents with scoped keys, and a
 * worked example — two tasks claimed and submitted so the receipt chain has
 * real evidence in it, one task held under an active lease, two queued.
 *
 *   bun prisma/seed.ts
 */
import { db } from "../src/lib/db";
import { hashPassword, generateApiKey, AGENT_SCOPES } from "../src/lib/auth";
import { claimTask, createAgent, createTask, ensureRepo, expireLeases, submitTask } from "../src/lib/forge";
import { createGitRepo } from "../src/lib/git/repos";
import { setMemberRole } from "../src/lib/rbac";
import { createPullRequest, addReview } from "../src/lib/git/pullrequests";
import { recordGateRun } from "../src/lib/gates";
import { commitFile, deleteRepo, headCommit, listRefs, repoPath } from "../src/lib/git/store";
import { recordPushReceipts } from "../src/lib/git/receipts";
import { passAllGates } from "../src/lib/gitagentic";
import { seedDemo } from "../src/lib/server-receipts";

const OWNER_EMAIL = "owner@agentgit.local";
const OWNER_PASSWORD = "agentgit12345";

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo seeding is intended for a disposable database");
  }
  console.log("→ resetting coordination plane");
  await db.submission.deleteMany({});
  await db.lease.deleteMany({});
  await db.receipt.deleteMany({});
  await db.task.deleteMany({});
  await db.apiKey.deleteMany({});
  await db.agent.deleteMany({});
  await db.repo.deleteMany({});
  await db.session.deleteMany({});
  await db.user.deleteMany({});

  const owner = await db.user.create({
    data: {
      email: OWNER_EMAIL,
      name: "Forge Owner",
      passwordHash: await hashPassword(OWNER_PASSWORD),
      role: "owner",
    },
  });
  await seedDemo(owner.id);
  console.log(`→ owner ${OWNER_EMAIL} / ${OWNER_PASSWORD}`);

  const repo = await ensureRepo({ ownerId: owner.id, slug: "agentgit", name: "agentgit", defaultBranch: "main" });

  // a real, cloneable repository with two commits and a signed receipt
  const ownerHandle = "forge-owner";
  await db.gitRepo.deleteMany({});
  await db.auditEvent.deleteMany({});
  await deleteRepo(ownerHandle, "demo");
  const gitRepo = await createGitRepo({
    owner: ownerHandle,
    name: "demo",
    description: "A real repository you can clone and push to",
    visibility: "public",
    createdById: owner.id,
  });
  const before = new Map<string, string>();
  for (const r of await listRefs(ownerHandle, "demo")) before.set(r.ref, r.sha);
  await commitFile({
    owner: ownerHandle,
    name: "demo",
    filePath: "src/app.ts",
    content: 'export const hello = (name: string) => `hello ${name}`;\n',
    message: "feat: add greeting helper",
    author: { name: "Planner-01", email: "planner@agents.local" },
  });
  const head = await headCommit(ownerHandle, "demo", "refs/heads/main");
  const after = new Map<string, string>();
  for (const r of await listRefs(ownerHandle, "demo")) after.set(r.ref, r.sha);
  await recordPushReceipts({ repoId: gitRepo.id, owner: ownerHandle, name: "demo", before, after });
  await db.gitRepo.update({
    where: { id: gitRepo.id },
    data: { headCommit: head },
  });

  // Independent gates: the server runs the demo repository's commands itself,
  // and the worked-example submissions point at that run.
  await db.gitRepo.update({
    where: { id: gitRepo.id },
    data: { gateCommands: JSON.stringify({ build: "node -p 1", tests: "node -p 1", lint: "true" }) },
  });
  const demoRepo = await db.gitRepo.findUniqueOrThrow({ where: { id: gitRepo.id } });
  const demoGates = await recordGateRun({ repo: demoRepo, commit: head as string });
  console.log(`→ repository ${ownerHandle}/demo at ${repoPath(ownerHandle, "demo")}`);
  const second = await ensureRepo({ ownerId: owner.id, slug: "chronicler", name: "chronicler" });

  const agentSpecs = [
    { handle: "claude-prism-01", model: "qwen3:8b" },
    { handle: "chronicler-02", model: "qwen3:32b" },
    { handle: "cli-anything-03", model: "qwen3:8b" },
  ];
  const agents: Awaited<ReturnType<typeof createAgent>>[] = [];
  for (const spec of agentSpecs) {
    const agent = await createAgent({ ...spec, ownerId: owner.id });
    const { plaintext, prefix, hash } = generateApiKey();
    await db.apiKey.create({
      data: { name: `${agent.handle} · default`, prefix, hash, scopes: AGENT_SCOPES.join(","), agentId: agent.id },
    });
    agents.push(agent);
    console.log(`→ agent ${agent.handle}  key ${plaintext}`);
  }

  const tasks = [
    {
      repoId: repo.id,
      title: "extract session check into src/auth/session.ts",
      spec: "# goal\nMove the session check out of the request handler into src/auth/session.ts and reuse it in the API routes.\n\n# gates\nbuild, tests, lint must pass. no public API change.",
      scope: "src/auth/, src/lib/session.ts",
      priority: 1,
      reward: 120,
    },
    {
      repoId: repo.id,
      title: "archive chronicler snapshot as a web receipt",
      spec: "# goal\nIngest the archived page, extract text, and submit it as a `web` source receipt so the archive is verifiable.\n\n# gates\nbuild, tests.",
      scope: "src/app/api/ingest/",
      priority: 2,
      reward: 60,
    },
    {
      repoId: second.id,
      title: "harden lease TTL sweep",
      spec: "# goal\nExpired leases must return tasks to the queue exactly once, even under concurrent sweeps.\n\n# gates\nbuild, tests, lint, test_not_weakened.",
      scope: "src/lib/forge.ts",
      priority: 1,
      reward: 200,
    },
    {
      repoId: repo.id,
      title: "add proof.json export to the CLI",
      spec: "# goal\n`ag proof <leaf>` prints the canonical proof.json for a receipt without a clone.\n\n# gates\nbuild, lint.",
      scope: "gitagentic/rust/src/",
      priority: 3,
      reward: 40,
    },
    {
      repoId: second.id,
      title: "index archived pages for full-text search",
      spec: "# goal\nBuild an FTS index over extracted snapshot text and expose `ag context` ranking on top of it.",
      scope: "src/lib/search/",
      priority: 2,
      reward: 150,
    },
  ];
  const created: Awaited<ReturnType<typeof createTask>>[] = [];
  for (const t of tasks) created.push(await createTask({ ...t, ownerId: owner.id }));
  console.log(`→ ${created.length} tasks queued`);

  // Worked example: one agent claims + submits two tasks → two new receipts.
  const [first, secondTask, third] = created;
  const firstClaim = await claimTask({ ownerId: owner.id, taskId: first.id, agentId: agents[0].id, ttlSeconds: 900 });
  const r1 = await submitTask({
    ownerId: owner.id,
    taskId: first.id,
    agentId: agents[0].id,
    leaseToken: firstClaim.lease.token,
    gateRunId: demoGates.run.id,
    output:
      "moved requireSession() into src/auth/session.ts; api/tasks/* now import it. build ok, 42 tests pass, lint clean.",
    gates: passAllGates(),
    model: "qwen3:8b",
  });

  const secondClaim = await claimTask({ ownerId: owner.id, taskId: secondTask.id, agentId: agents[1].id, ttlSeconds: 900 });
  const r2 = await submitTask({
    ownerId: owner.id,
    taskId: secondTask.id,
    agentId: agents[1].id,
    leaseToken: secondClaim.lease.token,
    gateRunId: demoGates.run.id,
    output: "snapshot archived: 412 KB html → 38 KB text, tree hash anchored as a web receipt.",
    gates: passAllGates(),
    model: "qwen3:32b",
    source: "web",
  });

  // A task held under an active lease, to show the lease plane in the UI.
  await claimTask({ ownerId: owner.id, taskId: third.id, agentId: agents[2].id, ttlSeconds: 1800 });

  // ── RBAC + a worked pull request ───────────────────────────────
  const maintainer = await db.user.create({
    data: { email: "maintainer@agentgit.local", name: "Mira Maintainer", passwordHash: await hashPassword("agentgit12345"), role: "member" },
  });
  await setMemberRole(gitRepo.id, maintainer.id, "maintainer");

  await commitFile({
    owner: ownerHandle,
    name: "demo",
    filePath: "src/auth.ts",
    content: "export const requireSession = (token?: string) => Boolean(token);\n",
    message: "feat(auth): add session guard",
    author: { name: "Coder-02", email: "coder@agents.local" },
    branch: "feature/auth",
    baseRef: "refs/heads/main",
  });

  const pr = await createPullRequest({
    repo: (await db.gitRepo.findUnique({ where: { id: gitRepo.id } }))!,
    title: "Add session guard",
    body: "Introduces requireSession() in src/auth.ts. Gates clean, one approval required.",
    sourceBranch: "feature/auth",
    targetBranch: "main",
    authorId: owner.id,
  });
  await addReview({ repo: (await db.gitRepo.findUnique({ where: { id: gitRepo.id } }))!, number: pr.number, reviewerId: maintainer.id, state: "approved", body: "Looks good." });
  console.log(`→ pull request #${pr.number} open with 1 approval (maintainer@agentgit.local / agentgit12345)`);

  await expireLeases(owner.id);
  const counts = {
    users: await db.user.count(),
    agents: await db.agent.count(),
    tasks: await db.task.count(),
    leases: await db.lease.count(),
    receipts: await db.receipt.count(),
  };
  console.log("→ seeded", counts, "leaves", r1.leafHex, r2.leafHex);
  console.log(`\nSign in at /login with ${OWNER_EMAIL} / ${OWNER_PASSWORD}\n`);
}

main()
  .then(async () => {
    await db.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
