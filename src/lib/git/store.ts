/**
 * Native Git object store.
 *
 * Repositories are real bare repos on disk. Git itself owns objects, refs,
 * packfiles and the transfer protocol; this module only locates repos and
 * shells out to the canonical implementation. Nothing here simulates Git.
 */
import { spawn } from "node:child_process";
import { mkdir, rm, stat, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { installUpdateHook } from "@/lib/git/hooks";

export const GIT_ROOT =
  process.env.AG_GIT_ROOT || path.join(process.cwd(), "storage", "git");

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export class GitError extends Error {
  constructor(
    public code: string,
    public status = 400,
    public detail?: unknown
  ) {
    super(typeof detail === "string" ? detail : code);
  }
}

/** Reject anything that could escape the storage root. */
export function assertName(value: string, kind = "name"): string {
  const clean = value.replace(/\.git$/, "");
  if (!NAME_RE.test(clean) || clean === "." || clean === ".." || clean.includes("..")) {
    throw new GitError(`invalid_${kind}`, 400, `invalid ${kind}: ${value}`);
  }
  return clean;
}

export function repoPath(owner: string, name: string): string {
  return path.join(GIT_ROOT, assertName(owner, "owner"), `${assertName(name, "repo")}.git`);
}

export interface GitResult {
  stdout: Buffer;
  stderr: string;
  code: number;
}

/** Run a git command. Binary-safe stdout, optional stdin for RPC. */
export function git(
  args: string[],
  opts: { input?: Buffer; cwd?: string; timeoutMs?: number; env?: Record<string, string> } = {}
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd: opts.cwd ?? GIT_ROOT,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        HOME: process.env.HOME ?? "/tmp",
        ...opts.env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new GitError("git_timeout", 504, `git ${args[0]} timed out`));
    }, opts.timeoutMs ?? 120_000);

    child.stdout.on("data", (c: Buffer) => out.push(c));
    child.stderr.on("data", (c: Buffer) => {
      err += c.toString();
      if (err.length > 64_000) err = err.slice(-32_000);
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new GitError("git_spawn_failed", 500, e.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout: Buffer.concat(out), stderr: err, code: code ?? 1 });
    });
    if (opts.input) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/** Create a bare repository. Idempotent — safe to call on an existing repo. */
export async function initBareRepo(owner: string, name: string): Promise<string> {
  const dir = repoPath(owner, name);
  await mkdir(path.dirname(dir), { recursive: true });
  try {
    await stat(dir);
  } catch {
    const res = await git(["init", "--bare", "--initial-branch=main", dir], { cwd: "/tmp" });
    if (res.code !== 0) throw new GitError("git_init_failed", 500, res.stderr);
    await git(["config", "core.logAllRefUpdates", "true"], { cwd: dir });
    await git(["config", "receive.denyDeleteCurrent", "ignore"], { cwd: dir });
    await git(["config", "gc.auto", "0"], { cwd: dir });
  }
  // protection is enforced by git, not by the API layer
  await installUpdateHook(dir);
  return dir;
}

export async function repoExists(owner: string, name: string): Promise<boolean> {
  try {
    const s = await stat(repoPath(owner, name));
    return s.isDirectory();
  } catch {
    return false;
  }
}

export interface RefRow {
  ref: string;
  sha: string;
  type: string;
}

export async function listRefs(owner: string, name: string): Promise<RefRow[]> {
  const dir = repoPath(owner, name);
  const res = await git(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(objecttype)"], { cwd: dir });
  if (res.code !== 0) throw new GitError("git_refs_failed", 500, res.stderr);
  return res.stdout
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [ref, sha, type] = line.split("\0");
      return { ref, sha, type };
    });
}

export interface CommitRow {
  sha: string;
  author: string;
  email: string;
  timestamp: number;
  subject: string;
}

export async function logCommits(
  owner: string,
  name: string,
  ref = "HEAD",
  limit = 30
): Promise<CommitRow[]> {
  const dir = repoPath(owner, name);
  const res = await git(
    ["log", `--max-count=${limit}`, "--format=%H%x00%an%x00%ae%x00%at%x00%s", ref, "--"],
    { cwd: dir }
  );
  if (res.code !== 0) return []; // empty repo
  return res.stdout
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha, author, email, ts, subject] = line.split("\0");
      return { sha, author, email, timestamp: Number(ts) * 1000, subject };
    });
}

export interface TreeRow {
  mode: string;
  type: string;
  sha: string;
  size: number;
  path: string;
}

export async function listTree(owner: string, name: string, ref = "HEAD"): Promise<TreeRow[]> {
  const dir = repoPath(owner, name);
  const res = await git(["ls-tree", "-r", "-l", ref], { cwd: dir });
  if (res.code !== 0) return [];
  return res.stdout
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [meta, filePath] = line.split("\t");
      const [mode, type, sha, size] = meta.trim().split(/\s+/);
      return { mode, type, sha, size: Number(size) || 0, path: filePath };
    });
}

export async function readBlob(owner: string, name: string, ref: string, filePath: string) {
  const dir = repoPath(owner, name);
  const spec = `${ref}:${filePath}`;
  const res = await git(["show", spec], { cwd: dir, timeoutMs: 20_000 });
  if (res.code !== 0) throw new GitError("blob_not_found", 404);
  return res.stdout;
}

export async function headCommit(owner: string, name: string, ref = "HEAD"): Promise<string | null> {
  const dir = repoPath(owner, name);
  const res = await git(["rev-parse", "--verify", "--quiet", ref], { cwd: dir });
  return res.code === 0 ? res.stdout.toString().trim() : null;
}

export async function repoSize(owner: string, name: string): Promise<number> {
  const dir = repoPath(owner, name);
  const res = await git(["count-objects", "-v"], { cwd: dir });
  if (res.code !== 0) return 0;
  const map = Object.fromEntries(
    res.stdout
      .toString()
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(": ") as [string, string])
  );
  const kb = Number(map["size"] ?? 0) + Number(map["size-pack"] ?? 0);
  return kb * 1024;
}

/** Raw commit object bytes — the thing a receipt hashes. */
export async function commitObject(owner: string, name: string, sha: string): Promise<Buffer> {
  const dir = repoPath(owner, name);
  const res = await git(["cat-file", "commit", sha], { cwd: dir, timeoutMs: 20_000 });
  if (res.code !== 0) throw new GitError("commit_not_found", 404);
  return res.stdout;
}

export async function treeOf(owner: string, name: string, sha: string): Promise<string> {
  const dir = repoPath(owner, name);
  const res = await git(["rev-parse", `${sha}^{tree}`], { cwd: dir });
  return res.stdout.toString().trim();
}

/** Binary-safe diff between two commits (empty tree for the first commit). */
export async function diffDigest(
  owner: string,
  name: string,
  oldSha: string | null,
  newSha: string
): Promise<string> {
  const dir = repoPath(owner, name);
  const args = oldSha
    ? ["diff", "--binary", oldSha, newSha]
    : ["diff-tree", "--binary", "--root", "-p", newSha];
  const res = await git(args, { cwd: dir, timeoutMs: 30_000 });
  return createHash("sha256").update(res.stdout).digest("hex");
}

export async function deleteRepo(owner: string, name: string): Promise<void> {
  await rm(repoPath(owner, name), { recursive: true, force: true });
}

/**
 * Write a file into the repo and commit it — templates, seeds and the
 * initial README. Uses a temporary index so nested paths (src/app.ts) work
 * exactly as they would through a real worktree.
 */
export async function commitFile(opts: {
  owner: string;
  name: string;
  filePath: string;
  content: string;
  message: string;
  author?: { name: string; email: string };
  branch?: string;
  /** Start the branch from this ref instead of the branch's own head. */
  baseRef?: string;
}): Promise<string> {
  const dir = repoPath(opts.owner, opts.name);
  const branch = opts.branch ?? "main";
  const ref = `refs/heads/${branch}`;
  const parent = opts.baseRef
    ? await headCommit(opts.owner, opts.name, opts.baseRef)
    : await headCommit(opts.owner, opts.name, ref);

  const blob = await git(["hash-object", "-w", "--stdin"], {
    cwd: dir,
    input: Buffer.from(opts.content, "utf8"),
  });
  if (blob.code !== 0) throw new GitError("git_hash_failed", 500, blob.stderr);
  const blobSha = blob.stdout.toString().trim();

  const indexFile = path.join(dir, `.tmp-index-${Date.now()}`);
  const env = { GIT_INDEX_FILE: indexFile };
  const cleanup = async () => {
    await rm(indexFile, { force: true });
    await rm(`${indexFile}.lock`, { force: true });
  };

  try {
    if (parent) {
      const read = await git(["read-tree", parent], { cwd: dir, env });
      if (read.code !== 0) throw new GitError("git_read_tree_failed", 500, read.stderr);
    }
    const add = await git(
      ["update-index", "--add", "--cacheinfo", `100644,${blobSha},${opts.filePath}`],
      { cwd: dir, env }
    );
    if (add.code !== 0) throw new GitError("git_index_failed", 500, add.stderr);

    const tree = await git(["write-tree"], { cwd: dir, env });
    if (tree.code !== 0) throw new GitError("git_write_tree_failed", 500, tree.stderr);
    const treeSha = tree.stdout.toString().trim();

    const author = opts.author ?? { name: "AgentGit", email: "agentgit@localhost" };
    const stamp = `${Math.floor(Date.now() / 1000)} +0000`;
    const commitArgs = ["commit-tree", treeSha, "-m", opts.message];
    if (parent) commitArgs.push("-p", parent);
    const commit = await git(commitArgs, {
      cwd: dir,
      env: {
        GIT_AUTHOR_NAME: author.name,
        GIT_AUTHOR_EMAIL: author.email,
        GIT_AUTHOR_DATE: stamp,
        GIT_COMMITTER_NAME: author.name,
        GIT_COMMITTER_EMAIL: author.email,
        GIT_COMMITTER_DATE: stamp,
      },
    });
    if (commit.code !== 0) throw new GitError("git_commit_failed", 500, commit.stderr);
    const sha = commit.stdout.toString().trim();
    const expectedOld = opts.baseRef ? "" : parent ?? "";
    const update = await git(["update-ref", ref, sha, expectedOld], { cwd: dir });
    if (update.code !== 0) throw new GitError("git_update_ref_failed", 500, update.stderr);
    return sha;
  } finally {
    await cleanup();
  }
}

export { readFile };

// ── ref / graph plumbing used by the merge engine ────────────────
export async function branchExists(owner: string, name: string, branch: string): Promise<boolean> {
  return (await headCommit(owner, name, `refs/heads/${branch}`)) !== null;
}

export async function mergeBase(owner: string, name: string, a: string, b: string): Promise<string | null> {
  const dir = repoPath(owner, name);
  const res = await git(["merge-base", a, b], { cwd: dir });
  return res.code === 0 ? res.stdout.toString().trim() : null;
}

export async function isAncestor(owner: string, name: string, a: string, b: string): Promise<boolean> {
  const dir = repoPath(owner, name);
  const res = await git(["merge-base", "--is-ancestor", a, b], { cwd: dir });
  return res.code === 0;
}

export async function aheadBehind(
  owner: string,
  name: string,
  base: string,
  head: string
): Promise<{ behind: number; ahead: number }> {
  const dir = repoPath(owner, name);
  const res = await git(["rev-list", "--left-right", "--count", `${base}...${head}`], { cwd: dir });
  if (res.code !== 0) return { behind: 0, ahead: 0 };
  const [behind, ahead] = res.stdout.toString().trim().split(/\s+/).map(Number);
  return { behind: behind || 0, ahead: ahead || 0 };
}

export interface DiffFile {
  status: string;
  path: string;
  additions: number;
  deletions: number;
}

export async function diffFiles(
  owner: string,
  name: string,
  base: string,
  head: string
): Promise<DiffFile[]> {
  const dir = repoPath(owner, name);
  const res = await git(["diff", "--numstat", "--no-renames", base, head], { cwd: dir });
  if (res.code !== 0) return [];
  return res.stdout
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [add, del, ...rest] = line.split("\t");
      const filePath = rest.join("\t");
      const additions = add === "-" ? 0 : Number(add);
      const deletions = del === "-" ? 0 : Number(del);
      return { status: "modified", path: filePath, additions, deletions };
    });
}

export async function diffPatch(
  owner: string,
  name: string,
  base: string,
  head: string,
  maxBytes = 200_000
): Promise<string> {
  const dir = repoPath(owner, name);
  const res = await git(["diff", "--no-color", base, head], { cwd: dir, timeoutMs: 30_000 });
  const text = res.stdout.toString("utf8");
  return text.length > maxBytes ? `${text.slice(0, maxBytes)}\n… diff truncated …\n` : text;
}

/** Three-way merge of two commits into a tree. Returns conflicts if any. */
export async function mergeTrees(
  owner: string,
  name: string,
  base: string,
  head: string
): Promise<{ tree: string | null; conflicts: boolean; output: string }> {
  const dir = repoPath(owner, name);
  const res = await git(["merge-tree", "--write-tree", base, head], { cwd: dir, timeoutMs: 60_000 });
  const out = res.stdout.toString("utf8").trim();
  if (res.code === 0) return { tree: out.split("\n")[0], conflicts: false, output: out };
  return { tree: null, conflicts: true, output: `${out}\n${res.stderr}`.trim() };
}

export async function commitTree(opts: {
  owner: string;
  name: string;
  tree: string;
  parents: string[];
  message: string;
  author: { name: string; email: string };
}): Promise<string> {
  const dir = repoPath(opts.owner, opts.name);
  const stamp = `${Math.floor(Date.now() / 1000)} +0000`;
  const args = ["commit-tree", opts.tree, "-m", opts.message];
  for (const p of opts.parents) args.push("-p", p);
  const res = await git(args, {
    cwd: dir,
    env: {
      GIT_AUTHOR_NAME: opts.author.name,
      GIT_AUTHOR_EMAIL: opts.author.email,
      GIT_AUTHOR_DATE: stamp,
      GIT_COMMITTER_NAME: opts.author.name,
      GIT_COMMITTER_EMAIL: opts.author.email,
      GIT_COMMITTER_DATE: stamp,
    },
  });
  if (res.code !== 0) throw new GitError("git_commit_failed", 500, res.stderr);
  return res.stdout.toString().trim();
}

export async function updateRef(
  owner: string,
  name: string,
  ref: string,
  sha: string,
  expectedOld?: string | null
): Promise<void> {
  const dir = repoPath(owner, name);
  const args = ["update-ref", ref, sha];
  if (expectedOld) args.push(expectedOld);
  const res = await git(args, { cwd: dir });
  if (res.code !== 0) throw new GitError("git_update_ref_failed", 409, res.stderr);
}

export async function deleteRef(owner: string, name: string, ref: string): Promise<void> {
  const dir = repoPath(owner, name);
  await git(["update-ref", "-d", ref], { cwd: dir });
}
