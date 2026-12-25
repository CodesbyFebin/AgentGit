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
import { gateCommandsConfigured, gateConfigDigest, latestGateRun, parseGateCommands } from "@/lib/gates";
import { GitError, aheadBehind, branchExists, commitTree, diffFiles, diffPatch, headCommit, isAncestor, listRefs, mergeTrees, treeOf, updateRef } from "@/lib/git/store";

export type MergeStrategy = "merge" | "squash" | "fast-forward";
export const MERGE_STRATEGIES: MergeStrategy[] = ["merge", "squash", "fast-forward"];

type ReviewRow = { reviewerId: string; state: string; headSha?: string | null; createdAt: Date };

/** The most recent review from each reviewer (a later review replaces an earlier one). */
function latestByReviewer(reviews: ReviewRow[]): Map<string, ReviewRow> {
  const latest = new Map<string, ReviewRow>();
  for (const review of reviews) {
    const current = latest.get(review.reviewerId);
    if (!current || review.createdAt.getTime() >= current.createdAt.getTime()) {
      latest.set(review.reviewerId, review);
    }
  }
  return latest;
}

/**
 * Approvals for one source head. Each reviewer counts once, and an approval
 * only counts for the commit it was given on: a review recorded before the
 * source branch moved no longer satisfies the policy. Reviews written before
 * head binding existed (empty headSha) are treated as bound to the head the
 * pull request was opened at.
 */
export function approvalSummary(reviews: ReviewRow[], head: string, prHeadSha: string) {
  let approvals = 0;
  let changesRequested = false;
  for (const review of latestByReviewer(reviews).values()) {
    if (review.state === "changes_requested") {
      changesRequested = true;
      continue;
    }
    if (review.state !== "approved") continue;
    const boundTo = review.headSha || prHeadSha;
    if (boundTo === head) approvals += 1;
  }
  return { approvals, changesRequested };
}

type RepoRow = {
  id: string;
  owner: string;
  name: string;
  defaultBranch: string;
  protectedBranches: string;
  requiredApprovals: number;
  gateCommands: string;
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
  await reconcilePullRequests(repoId);
  return db.pullRequest.findMany({
    where: { repoId, ...(status && status !== "all" ? { status } : {}) },
    orderBy: [{ status: "asc" }, { number: "desc" }],
    include: { _count: { select: { reviews: true } } },
  });
}

export async function pullDetail(repo: RepoRow, number: number) {
  await reconcilePullRequests(repo.id);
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
  const { approvals, changesRequested } = approvalSummary(pr.reviews, head ?? pr.headSha, pr.headSha);
  const headMoved = !!head && head !== pr.headSha;
  const gateCommands = parseGateCommands(repo.gateCommands);
  const gatesConfigured = gateCommandsConfigured(gateCommands);
  const gateRun = gatesConfigured && head ? await latestGateRun(repo.id, head) : null;
  const gatesCurrent = Boolean(gateRun && gateRun.configDigest === gateConfigDigest(gateCommands));
  const gatesPassed = !gatesConfigured || (gatesCurrent && gateRun?.status === "passed");

  return {
    pr,
    diff: { files, patch, ahead: counts.ahead, behind: counts.behind },
    approvals,
    changesRequested,
    branchHeads: { base, head },
    baseMoved: !!base && base !== pr.baseSha,
    headMoved,
    gates: { configured: gatesConfigured, passed: gatesPassed, current: gatesCurrent, run: gateRun },
    canMerge:
      pr.status === "open" &&
      !!base &&
      !!head &&
      base === pr.baseSha &&
      !headMoved &&
      gatesPassed &&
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

  // A review is given on one exact commit. New commits on the source branch
  // move the pull request's head, and earlier approvals stop counting for it.
  const head = await headCommit(opts.repo.owner, opts.repo.name, `refs/heads/${pr.sourceBranch}`);
  if (!head) throw new GitError("source_branch_not_found", 404);
  if (head !== pr.headSha) {
    await db.pullRequest.update({ where: { id: pr.id }, data: { headSha: head } });
  }

  const review = await db.pullRequestReview.create({
    data: {
      pullId: pr.id,
      reviewerId: opts.reviewerId,
      state: opts.state,
      headSha: head,
      body: opts.body?.slice(0, 4000) ?? null,
    },
  });
  await record({
    actorType: "user",
    actorId: opts.reviewerId,
    action: `pull_request.${opts.state}`,
    target: `${opts.repo.owner}/${opts.repo.name}#${opts.number}`,
    meta: { review: review.id, headSha: head },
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
  if (head !== pr.headSha) {
    throw new GitError("source_branch_moved", 409, { expected: pr.headSha, actual: head });
  }
  const { approvals, changesRequested } = approvalSummary(pr.reviews, head, pr.headSha);
  if (protectedBranch && approvals < repo.requiredApprovals) {
    throw new GitError("approvals_required", 409, {
      required: repo.requiredApprovals,
      approvals,
    });
  }
  if (changesRequested) throw new GitError("changes_requested", 409);
  // Gates are executed by the server for this exact head; a self-reported
  // verdict never substitutes for a run.
  const gateCommands = parseGateCommands(repo.gateCommands);
  if (gateCommandsConfigured(gateCommands)) {
    const gateRun = await latestGateRun(repo.id, head);
    if (!gateRun) throw new GitError("gates_required", 409, { commit: head });
    if (gateRun.configDigest !== gateConfigDigest(gateCommands)) {
      // the gate configuration changed after this run — it no longer counts
      throw new GitError("gates_stale", 409, { commit: head, run: gateRun.id });
    }
    if (gateRun.status !== "passed") {
      throw new GitError("gates_not_passed", 409, { commit: head, run: gateRun.id, status: gateRun.status });
    }
  }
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

  // Two-phase merge. The intent is written first, so a crash after the ref
  // moves is recoverable: reconcilePullRequests() finds `merging` rows and
  // either finishes the evidence or puts the pull request back to `open`.
  const intent = await db.pullRequest.update({
    where: { id: pr.id },
    data: {
      status: "merging",
      mergedById: opts.actorId,
      mergeSha,
      mergeStrategy: opts.strategy,
      baseSha: base,
    },
  });

  try {
    await updateRef(repo.owner, repo.name, target, mergeSha, base);
  } catch (error) {
    await db.pullRequest
      .update({
        where: { id: pr.id },
        data: { status: "open", mergedById: null, mergeSha: null, mergeStrategy: null },
      })
      .catch(() => {});
    throw error;
  }

  const updated = await finalizeMerge(repo, intent);

  await record({
    actorType: "user",
    actorId: opts.actorId,
    action: "pull_request.merge",
    target: `${repo.owner}/${repo.name}#${pr.number}`,
    meta: { strategy: opts.strategy, mergeSha, parents },
  });

  return { pr: updated, mergeSha, strategy: opts.strategy };
}

/**
 * Finish a merge whose ref already moved: write the push receipts (once) and
 * mark the pull request merged. Safe to call more than once.
 */
async function finalizeMerge(
  repo: RepoRow,
  pr: { id: number; number: number; targetBranch: string; baseSha: string; mergeSha: string | null }
) {
  const targetRef = `refs/heads/${pr.targetBranch}`;
  if (pr.mergeSha) {
    const already = await db.gitReceipt.findFirst({
      where: { repoId: repo.id, ref: targetRef, newCommit: pr.mergeSha },
    });
    if (!already) {
      const after = new Map((await listRefs(repo.owner, repo.name)).map((r) => [r.ref, r.sha] as [string, string]));
      const before = new Map(after);
      before.set(targetRef, pr.baseSha);
      await recordPushReceipts({ repoId: repo.id, owner: repo.owner, name: repo.name, before, after });
    }
  }
  return db.pullRequest.update({
    where: { id: pr.id },
    data: { status: "merged", mergedAt: new Date() },
  });
}

/**
 * Recover pull requests left in `merging` by a crash. If the target ref already
 * points at the merge commit the merge is finished; if it does not, the pull
 * request returns to `open` so it can be merged again.
 */
export async function reconcilePullRequests(repoId: string) {
  const pending = await db.pullRequest.findMany({ where: { repoId, status: "merging" } });
  if (!pending.length) return 0;
  const repo = await db.gitRepo.findUnique({ where: { id: repoId } });
  if (!repo) return 0;
  for (const pr of pending) {
    const target = await headCommit(repo.owner, repo.name, `refs/heads/${pr.targetBranch}`);
    if (pr.mergeSha && target === pr.mergeSha) {
      await finalizeMerge(repo, pr);
    } else {
      await db.pullRequest.update({
        where: { id: pr.id },
        data: { status: "open", mergedById: null, mergeSha: null, mergeStrategy: null },
      });
    }
  }
  return pending.length;
}

export async function closePullRequest(repo: RepoRow, number: number, actorId: string) {
  await reconcilePullRequests(repo.id);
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
