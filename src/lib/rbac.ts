/**
 * Role-based access control for repositories.
 *
 *   admin      — everything, including deleting the repository
 *   maintainer — push to protected branches, merge pull requests, manage members
 *   writer     — push to unprotected branches, open pull requests
 *   reader     — clone and read (private repos only)
 *
 * The owner of the repository is implicitly an admin.
 */
import { db } from "@/lib/db";
import { GitError } from "@/lib/git/store";

export const ROLES = ["reader", "writer", "maintainer", "admin"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { reader: 1, writer: 2, maintainer: 3, admin: 4 };

export function rank(role: Role | null | undefined): number {
  return role ? RANK[role] ?? 0 : 0;
}

export function atLeast(role: Role | null | undefined, required: Role): boolean {
  return rank(role) >= RANK[required];
}

export interface RepoRef {
  id: string;
  createdById: string | null;
  visibility: string;
  protectedBranches: string;
}

/** Effective role of a user in a repo, or null. */
export async function roleFor(
  repo: RepoRef,
  userId: string | null | undefined
): Promise<Role | null> {
  if (!userId) return null;
  if (repo.createdById === userId) return "admin";
  const member = await db.repoMember.findUnique({
    where: { repoId_userId: { repoId: repo.id, userId } },
  });
  if (!member) return null;
  return (ROLES as readonly string[]).includes(member.role) ? (member.role as Role) : "reader";
}

export function isProtected(repo: { protectedBranches: string }, branch: string): boolean {
  return repo.protectedBranches
    .split(",")
    .map((b) => b.trim())
    .filter(Boolean)
    .includes(branch);
}

/** Throw a 403 unless the user holds at least `required` in this repo. */
export async function requireRole(
  repo: RepoRef,
  userId: string | null | undefined,
  required: Role
): Promise<Role> {
  const role = await roleFor(repo, userId);
  if (!atLeast(role, required)) {
    throw new GitError("insufficient_role", 403, { required, role });
  }
  return role as Role;
}

export async function setMemberRole(repoId: string, userId: string, role: Role) {
  return db.repoMember.upsert({
    where: { repoId_userId: { repoId, userId } },
    update: { role },
    create: { repoId, userId, role },
  });
}

export async function listMembers(repoId: string) {
  const members = await db.repoMember.findMany({ where: { repoId }, orderBy: { createdAt: "asc" } });
  const users = await db.user.findMany({ where: { id: { in: members.map((m) => m.userId) } } });
  const byId = new Map(users.map((u) => [u.id, u]));
  return members.map((m) => ({
    id: m.id,
    userId: m.userId,
    role: m.role as Role,
    email: byId.get(m.userId)?.email ?? "unknown",
    name: byId.get(m.userId)?.name ?? null,
    createdAt: m.createdAt,
  }));
}
