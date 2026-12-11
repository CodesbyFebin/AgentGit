/**
 * Pull requests and the merge engine.
 *
 * A pull request is a proposal to move one branch onto another. Reviewing and
 * merging are real operations on the bare repository: the merge computes a
 * three-way tree with `git merge-tree`, writes a commit and moves the target
 * ref. Protected branches refuse direct pushes (see the update hook) and
 * require approvals before a merge — so the rule cannot be side-stepped.
 */
import { db } from "@/lib/db";
import { record } from "@/lib/audit";
import { isProtected, roleFor, atLeast } from "@/lib/rbac";
import { recordPushReceipts } from "@/lib/git/receipts";
import { GitError, aheadBehind, branchExists, commitTree, diffFiles, diffPatch, headCommit, isAncestor, listRefs, mergeTrees, treeOf, updateRef } from "@/lib/git/store";

export type MergeStrategy = "merge" | "squash" | "fast-forward";
export const MERGE_STRATEGIES: MergeStrategy[] = ["merge", "squash", "fast-forward"];

type RepoRow = {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  protectedBranches: string;
  requiredApprovals: number;
  createdById: string | null;
  visibility: string;
};

export async function createPullRequest(opts: {
  repo: RepoRow;
  title: string;
  body?: string;
  sourceBranch: string;
  targetBranch: string;
  authorId?: string | null;
  authorAgentId?: string | null;
}) {
  const { repo } = opts;
  if (!opts.title?.trim()) throw new GitError("title_required", 400);
  if (opts.sourceBranch === opts.targetBranch) throw new GitError("same_branch", 400);

  const head = await headCommit(repo.owner, repo.name, `refs/heads/${opts.sourceBranch}`);
  if (!head) throw new GitError("source_branch_not_found", 404);
  const base = await headCommit(repo.owner, repo.name, `refs/heads/${opts.targetBranch}`);
  if (!base) throw new GitError("target_branch_not_found", 404);

  const existing = await db.pullRequest.findFirst({
    where: { repoId: repo.id, sourceBranch: opts.sourceBranch, targetBranch: opts.targetBranch, status: "open" },
  });
  if (existing) throw new GitError("pull_request_exists", 409, `#${existing.number} is already open`);

  const last = await db.pullRequest.findFirst({ where: { repoId: repo.id }, orderBy: { number: "desc" } });
  const pr = await db.pullRequest.create({
    data: {
      repoId: repo.id,
      number: (last?.number ?? 0) + 1,
      title: opts.title.trim().slice(0, 200),
      body: (opts.body ?? "").slice(0, 20_000),
      sourceBranch: opts.sourceBranch,
      targetBranch: opts.targetBranch,
      headSha: head,
      baseSha: base,
      authorId: opts.authorId ?? null,
      authorAgentId: opts.authorAgentId ?? null,
    },
  });
  await record({
    actorType: opts.authorAgentId ? "agent" : "user",
    actorId: opts.authorAgentId ?? opts.authorId,
    action: "pull_request.open",
    target: `${repo.owner}/${repo.name}#${pr.number}`,
    meta: { source: pr.sourceBranch, target: pr.targetBranch, head },
  });
  return pr;
}

export async function listPullRequests(repoId: string, status?: string) {
  return db.pullRequest.findMany({
    where: { repoId, ...(status && status !== "all" ? { status } : {}) },
    orderBy: [{ status: "asc" }, { number: "desc" }],
    include: { _count: { select: { reviews: true } } },
  });
}

export async function pullDetail(repo: RepoRow, number: number) {
  const pr = await db.pullRequest.findUnique({
    where: { repoId_number: { repoId: repo.id, number } },
    include: { reviews: { orderBy: { createdAt: "asc" } } },
  });
  if (!pr) throw new GitError("pull_request_not_found", 404);

  const base = await headCommit(repo.owner, repo.name, `refs/heads/${pr.targetBranch}`);
  const head = await headCommit(repo.owner, repo.name, `refs/heads/${pr.sourceBranch}`);
  const counts = base && head ? await aheadBehind(repo.owner, repo.name, base, head) : { ahead: 0, behind: 0 };
  const files = base && head ? await diffFiles(repo.owner, repo.name, base, head) : [];
  const patch = base && head ? await diffPatch(repo.owner, repo.name, base, head) : "";
  const approvals = pr.reviews.filter((r) => r.state === "approved").length;
  const changesRequested = pr.reviews.some((r) => r.state === "changes_requested");

  return {
    pr,
    diff: { files, patch, ahead: counts.ahead, behind: counts.behind },
    approvals,
    changesRequested,
    branchHeads: { base, head },
    baseMoved: !!base && base !== pr.baseSha,
    canMerge:
      pr.status === "open" &&
      !!base &&
      !!head &&
      base === pr.baseSha &&
      approvals >= (isProtected(repo, pr.targetBranch) ? repo.requiredApprovals : 0) &&
      !changesRequested,
  };
}

export async function addReview(opts: {
  repo: RepoRow;
  number: number;
  reviewerId: string;
  state: "approved" | "changes_requested" | "commented";
  body?: string;
}) {
  const pr = await db.pullRequest.findUnique({
    where: { repoId_number: { repoId: opts.repo.id, number: opts.number } },
  });
  if (!pr) throw new GitError("pull_request_not_found", 404);
  if (pr.status !== "open") throw new GitError("pull_request_closed", 409);
  if (pr.authorId === opts.reviewerId) throw new GitError("cannot_review_own_pull_request", 403);

  const review = await db.pullRequestReview.create({
    data: {
      pullId: pr.id,
      reviewerId: opts.reviewerId,
      state: opts.state,
      body: opts.body?.slice(0, 4000) ?? null,
    },
  });
  await record({
    actorType: "user",
    actorId: opts.reviewerId,
    action: `pull_request.${opts.state}`,
    target: `${opts.repo.owner}/${opts.repo.name}#${opts.number}`,
    meta: { review: review.id },
  });
  return review;
}

/** Merge a pull request into its target branch, producing evidence. */
export async function mergePullRequest(opts: {
  repo: RepoRow;
  number: number;
  actorId: string;
  actorName: string;
  actorEmail: string;
  strategy: MergeStrategy;
}) {
  const { repo } = opts;
  const pr = await db.pullRequest.findUnique({
    where: { repoId_number: { repoId: repo.id, number: opts.number } },
    include: { reviews: true },
  });
  if (!pr) throw new GitError("pull_request_not_found", 404);
  if (pr.status !== "open") throw new GitError("pull_request_closed", 409);

  const role = await roleFor(repo, opts.actorId);
  if (!atLeast(role, "maintainer")) throw new GitError("insufficient_role", 403, "merge requires maintainer");

  const target = `refs/heads/${pr.targetBranch}`;
  const base = await headCommit(repo.owner, repo.name, target);
  const head = await headCommit(repo.owner, repo.name, `refs/heads/${pr.sourceBranch}`);
  if (!base) throw new GitError("target_branch_not_found", 404);
  if (!head) throw new GitError("source_branch_not_found", 404);

  const protectedBranch = isProtected(repo, pr.targetBranch);
  const approvals = pr.reviews.filter((r) => r.state === "approved").length;
  const changesRequested = pr.reviews.some((r) => r.state === "changes_requested");
  if (protectedBranch && approvals < repo.requiredApprovals) {
    throw new GitError("approvals_required", 409, {
      required: repo.requiredApprovals,
      approvals,
    });
  }
  if (changesRequested) throw new GitError("changes_requested", 409);
  if (base !== pr.baseSha) {
    throw new GitError("base_branch_moved", 409, { expected: pr.baseSha, actual: base });
  }

  const fastForwardable = await isAncestor(repo.owner, repo.name, base, head);
  let mergeSha = head;
  let parents: string[] = [head];

  if (opts.strategy === "fast-forward") {
    if (!fastForwardable) throw new GitError("not_fast_forwardable", 409);
    mergeSha = head;
  } else if (opts.strategy === "squash") {
    const tree = await treeOf(repo.owner, repo.name, head);
    mergeSha = await commitTree({
      owner: repo.owner,
      name: repo.name,
      tree,
      parents: [base],
      message: `${pr.title} (#${pr.number})`,
      author: { name: opts.actorName, email: opts.actorEmail },
    });
    parents = [base];
  } else {
    const merged = await mergeTrees(repo.owner, repo.name, base, head);
    if (merged.conflicts || !merged.tree) {
      throw new GitError("merge_conflict", 409, merged.output.slice(0, 2000));
    }
    mergeSha = await commitTree({
      owner: repo.owner,
      name: repo.name,
      tree: merged.tree,
      parents: [base, head],
      message: `Merge pull request #${pr.number}: ${pr.title}`,
      author: { name: opts.actorName, email: opts.actorEmail },
    });
    parents = [base, head];
  }

  const before = new Map((await listRefs(repo.owner, repo.name)).map((r) => [r.ref, r.sha] as [string, string]));
  await updateRef(repo.owner, repo.name, target, mergeSha, base);
  const after = new Map((await listRefs(repo.owner, repo.name)).map((r) => [r.ref, r.sha] as [string, string]));

  await recordPushReceipts({
    repoId: repo.id,
    owner: repo.owner,
    name: repo.name,
    before,
    after,
  });

  const updated = await db.pullRequest.update({
    where: { id: pr.id },
    data: {
      status: "merged",
      mergedAt: new Date(),
      mergedById: opts.actorId,
      mergeSha,
      mergeStrategy: opts.strategy,
      baseSha: base,
    },
  });

  await record({
    actorType: "user",
    actorId: opts.actorId,
    action: "pull_request.merge",
    target: `${repo.owner}/${repo.name}#${pr.number}`,
    meta: { strategy: opts.strategy, mergeSha, parents },
  });

  return { pr: updated, mergeSha, strategy: opts.strategy };
}

export async function closePullRequest(repo: RepoRow, number: number, actorId: string) {
  const pr = await db.pullRequest.findUnique({
    where: { repoId_number: { repoId: repo.id, number } },
  });
  if (!pr) throw new GitError("pull_request_not_found", 404);
  if (pr.status !== "open") throw new GitError("pull_request_closed", 409);
  const role = await roleFor(repo, actorId);
  if (!atLeast(role, "writer")) throw new GitError("insufficient_role", 403);
  const updated = await db.pullRequest.update({ where: { id: pr.id }, data: { status: "closed" } });
  await record({
    actorType: "user",
    actorId,
    action: "pull_request.close",
    target: `${repo.owner}/${repo.name}#${number}`,
  });
  return updated;
}

export { branchExists };
