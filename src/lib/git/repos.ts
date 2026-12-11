/** Repository lifecycle: create on disk, index in the DB, keep metadata fresh. */
import { generateKeyPairSync } from "node:crypto";
import type { GitRepo } from "@prisma/client";
import { roleFor } from "@/lib/rbac";
import { db } from "@/lib/db";
import { GitError, assertName, commitFile, headCommit, initBareRepo, listRefs, repoSize } from "@/lib/git/store";

export interface CreateRepoInput {
  owner: string;
  name: string;
  description?: string;
  visibility?: "public" | "private";
  defaultBranch?: string;
  createdById?: string | null;
  /** Write a starter README so the repo is cloneable immediately. */
  withReadme?: boolean;
}

export function repoKeypair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

export async function createGitRepo(input: CreateRepoInput) {
  const owner = assertName(input.owner, "owner");
  const name = assertName(input.name, "repo");
  const existing = await db.gitRepo.findUnique({ where: { owner_name: { owner, name } } });
  if (existing) throw new GitError("repo_exists", 409, `${owner}/${name} already exists`);

  const diskPath = await initBareRepo(owner, name);
  const keys = repoKeypair();
  const repo = await db.gitRepo.create({
    data: {
      owner,
      name,
      description: input.description?.slice(0, 280) ?? null,
      visibility: input.visibility === "public" ? "public" : "private",
      defaultBranch: input.defaultBranch || "main",
      diskPath,
      createdById: input.createdById ?? null,
      ...keys,
    },
  });

  if (input.withReadme !== false) {
    await commitFile({
      owner,
      name,
      filePath: "README.md",
      content: `# ${owner}/${name}\n\n${input.description ?? "Created with AgentGit."}\n`,
      message: "Initial commit",
      author: { name: "AgentGit", email: "agentgit@localhost" },
      branch: repo.defaultBranch,
    });
  }
  return syncMeta(repo.id);
}

export async function getGitRepo(owner: string, name: string) {
  return db.gitRepo.findUnique({ where: { owner_name: { owner, name } } });
}

export async function listGitRepos(userId: string) {
  return db.gitRepo.findMany({
    where: { OR: [{ createdById: userId }, { members: { some: { userId } } }] },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { receipts: true } } },
  });
}

/** Refresh head + size from the actual repository on disk. */
export async function syncMeta(repoId: string) {
  const repo = await db.gitRepo.findUnique({ where: { id: repoId } });
  if (!repo) throw new GitError("repo_not_found", 404);
  const head = await headCommit(repo.owner, repo.name, `refs/heads/${repo.defaultBranch}`);
  const size = await repoSize(repo.owner, repo.name);
  return db.gitRepo.update({ where: { id: repo.id }, data: { headCommit: head, sizeBytes: size } });
}

export async function getMemberRepo(owner: string, name: string, userId: string) {
  const repo = await getGitRepo(owner, name);
  if (!repo) return null;
  const role = await roleFor(repo, userId);
  return role ? { repo, role } : null;
}

export function publicRepo<T extends GitRepo>(repo: T) {
  const { privateKeyPem, diskPath, ...metadata } = repo;
  return metadata;
}

export async function repoDetail(repo: GitRepo) {
  const { owner, name } = repo;
  const refs = await listRefs(owner, name);
  return {
    repo: publicRepo(repo),
    refs,
    branches: refs.filter((r) => r.ref.startsWith("refs/heads/")).map((r) => r.ref.replace("refs/heads/", "")),
    tags: refs.filter((r) => r.ref.startsWith("refs/tags/")).map((r) => r.ref.replace("refs/tags/", "")),
  };
}
