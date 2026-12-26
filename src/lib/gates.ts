/**
 * Independent quality gates.
 *
 * The server — not the agent — runs the repository's build, test and lint
 * commands against a checked-out commit, in a throwaway directory, with a
 * timeout and an output cap. A gate run is bound to the exact commit it ran
 * on, so an approval or a merge can only rely on gates for that commit.
 *
 * Commands come from the repository's own `gateCommands` JSON, set by an
 * admin; nothing an agent submits can change them or stand in for a run.
 */
import { createHash } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { GitError, git, repoPath } from "@/lib/git/store";

export interface GateCommands {
  build?: string;
  tests?: string;
  lint?: string;
}

const GATE_TIMEOUT_MS = (() => {
  const raw = Number(process.env.AG_GATE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.min(raw, 600_000) : 120_000;
})();
const MAX_OUTPUT = 64 * 1024;
const COMMAND_KEYS: (keyof GateCommands)[] = ["build", "tests", "lint"];

/**
 * Isolation backend. Repository-controlled commands run inside an
 * unprivileged user namespace with no network, a fresh PID namespace, a
 * read-only view of the system directories, an empty /tmp, /home, /root,
 * /var, /run, /srv, /opt and /scratch, and a writable copy of the checkout
 * alone. Memory and CPU are capped with ulimit. If the kernel cannot provide
 * the sandbox the gates refuse to run — there is no fallback to the host.
 * `AG_GATE_ISOLATION=none` is honoured only outside production, for a test
 * harness whose kernel cannot create user namespaces.
 */
const ISOLATION = (process.env.AG_GATE_ISOLATION ?? "unshare").toLowerCase();
const ISOLATED = ISOLATION !== "none" || process.env.NODE_ENV === "production";
/** Processes (threads count) and largest file a gate command may create. */
const PROCESS_LIMIT = (() => {
  const raw = Number(process.env.AG_GATE_PROCESS_LIMIT);
  return Number.isFinite(raw) && raw >= 8 ? Math.min(raw, 4096) : 128;
})();
const FILE_KB_LIMIT = (() => {
  const raw = Number(process.env.AG_GATE_FILE_MB);
  return Number.isFinite(raw) && raw >= 1 ? Math.min(raw, 1024) * 1024 : 64 * 1024;
})();

const MEMORY_MB = (() => {
  const raw = Number(process.env.AG_GATE_MEMORY_MB);
  return Number.isFinite(raw) && raw >= 64 ? Math.min(raw, 16384) : 2048;
})();

/** Runs inside the namespace: lock down the filesystem, then exec the command. */
const SANDBOX_SCRIPT = `set -eu
mount --make-rprivate /
for d in /usr /bin /sbin /lib /lib64 /etc; do
  if [ -d "$d" ]; then mount --bind "$d" "$d"; mount -o remount,bind,ro "$d"; fi
done
mount -t tmpfs tmpfs /mnt
mkdir -p /mnt/work
mount --bind "$AG_GATE_WORKDIR" /mnt/work
for d in /tmp /home /root /var /run /srv /opt /scratch; do
  if [ -d "$d" ]; then mount -t tmpfs tmpfs "$d" 2>/dev/null || true; fi
done
cd /mnt/work
ulimit -v "$AG_GATE_MEM_KB"
ulimit -t "$AG_GATE_CPU"
ulimit -u "$AG_GATE_PROCS"
ulimit -f "$AG_GATE_FILE_KB"
exec /bin/bash -c "$AG_GATE_COMMAND"
`;

export type IsolationLevel = "fs" | "net" | "none";

let levelProbe: Promise<IsolationLevel> | null = null;

/**
 * Which sandbox this kernel can actually build:
 *   fs  — user + mount + net + pid namespaces, read-only system dirs, masked
 *         home/tmp/var, only the checkout writable
 *   net — user + net + pid namespaces, no filesystem masking (a kernel that
 *         refuses mount operations inside a user namespace)
 *   none — neither; the gates refuse to run
 */
function isolationLevel(): Promise<IsolationLevel> {
  // a test-harness switch that can only fail closed: it makes the sandbox
  // unavailable, it never enables execution on the host
  if (ISOLATION === "unavailable") return Promise.resolve("none");
  if (!levelProbe) {
    levelProbe = (async () => {
      const run = (args: string[], env: Record<string, string>) =>
        new Promise<boolean>((resolve) => {
          const child: ChildProcess = spawn("unshare", args, { stdio: "ignore", env: { ...process.env, ...env } });
          child.on("error", () => resolve(false));
          child.on("close", (code) => resolve(code === 0));
        });
      if (await run(
        ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--mount-proc", "/bin/bash", "-c", SANDBOX_SCRIPT],
        {
          AG_GATE_WORKDIR: os.tmpdir(),
          AG_GATE_MEM_KB: String(MEMORY_MB * 1024),
          AG_GATE_CPU: "5",
          AG_GATE_PROCS: String(PROCESS_LIMIT),
          AG_GATE_FILE_KB: String(FILE_KB_LIMIT),
          AG_GATE_COMMAND: "true",
        }
      )) return "fs";
      if (await run(["--user", "--map-root-user", "--net", "--pid", "--fork", "/bin/bash", "-c", "true"], {})) return "net";
      return "none";
    })();
  }
  return levelProbe;
}

/** Accept a JSON object (or its string form) and keep only string commands. */
export function parseGateCommands(raw: unknown): GateCommands {
  let value: unknown = raw;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return {};
    try {
      value = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object") return {};
  const source = value as Record<string, unknown>;
  const commands: GateCommands = {};
  for (const key of COMMAND_KEYS) {
    const command = source[key];
    if (typeof command === "string" && command.trim()) commands[key] = command.trim().slice(0, 1000);
  }
  return commands;
}

export function gateCommandsConfigured(commands: GateCommands): boolean {
  return COMMAND_KEYS.some((key) => Boolean(commands[key]));
}

/** Digest of the exact command set. A run only counts while the repository's
 *  gate configuration still hashes to the same value. */
export function gateConfigDigest(commands: GateCommands): string {
  const canonical = COMMAND_KEYS.map((key) => [key, commands[key] ?? null] as const);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export interface CommandResult {
  command: string;
  exitCode: number | null;
  passed: boolean;
  timedOut: boolean;
  output: string;
  durationMs: number;
}

export interface GateVerdict {
  status: "passed" | "failed";
  isolation: IsolationLevel;
  build: boolean;
  testsPass: boolean;
  lintClean: boolean;
  durationMs: number;
  results: CommandResult[];
}

/** Run one shell command in `dir`, inside the isolation backend. Output is
 *  capped; the process group is killed on timeout; the child gets a minimal
 *  environment (no secrets) and no network. */
async function runCommand(dir: string, command: string, timeoutMs: number, level: IsolationLevel): Promise<CommandResult> {
  const sandboxEnv = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: dir,
    TMPDIR: dir,
    CI: "1",
    NODE_ENV: "test" as const,
    AG_GATE_WORKDIR: dir,
    AG_GATE_COMMAND: command,
    AG_GATE_MEM_KB: String(MEMORY_MB * 1024),
    AG_GATE_CPU: String(Math.ceil(timeoutMs / 1000)),
    AG_GATE_PROCS: String(PROCESS_LIMIT),
    AG_GATE_FILE_KB: String(FILE_KB_LIMIT),
  };
  const direct: [string, string[]] = ["/bin/bash", ["-c", `set -eu; ulimit -v "$AG_GATE_MEM_KB"; ulimit -t "$AG_GATE_CPU"; cd "$AG_GATE_WORKDIR"; exec /bin/bash -c "$AG_GATE_COMMAND"`]];
  const argv: [string, string[]] =
    level === "fs"
      ? ["unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--mount-proc", "/bin/bash", "-c", SANDBOX_SCRIPT]]
      : level === "net"
        ? ["unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "/bin/bash", "-c", `set -eu; ulimit -v "$AG_GATE_MEM_KB"; ulimit -t "$AG_GATE_CPU"; ulimit -u "$AG_GATE_PROCS"; ulimit -f "$AG_GATE_FILE_KB"; cd "$AG_GATE_WORKDIR"; exec /bin/bash -c "$AG_GATE_COMMAND"`]]
        : direct;
  return new Promise((resolve) => {
    const started = Date.now();
    const child: ChildProcess = spawn(argv[0], argv[1], {
      cwd: dir,
      detached: true,
      env: sandboxEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let timedOut = false;
    const collect = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT) output += chunk.toString("utf8").slice(0, MAX_OUTPUT - output.length);
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ command, exitCode: null, passed: false, timedOut: false, output: String(error), durationMs: Date.now() - started });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        command,
        exitCode: code,
        passed: code === 0 && !timedOut,
        timedOut,
        output,
        durationMs: Date.now() - started,
      });
    });
  });
}

/** Materialise `commit` from the bare repository into `dir`. */
async function checkoutCommit(owner: string, name: string, commit: string, dir: string): Promise<void> {
  const archive = await git(["--git-dir", repoPath(owner, name), "archive", "--format=tar", commit], { timeoutMs: 60_000 });
  if (archive.code !== 0) throw new GitError("commit_not_found", 404, archive.stderr.slice(0, 200));
  const tarFile = path.join(dir, "..", `${path.basename(dir)}.tar`);
  await writeFile(tarFile, archive.stdout);
  try {
    await new Promise<void>((resolve, reject) => {
      const tar = spawn("tar", ["-xf", tarFile, "-C", dir], { stdio: "ignore" });
      tar.on("error", reject);
      tar.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`tar exited ${code}`))));
    });
  } finally {
    await rm(tarFile, { force: true });
  }
}

/** Execute the repository's configured gates against one commit. */
export async function runCommitGates(opts: {
  owner: string;
  name: string;
  commit: string;
  commands: GateCommands;
}): Promise<GateVerdict> {
  const started = Date.now();
  const level = ISOLATED ? await isolationLevel() : "none";
  if (ISOLATED && level === "none") {
    throw new GitError("gate_isolation_unavailable", 503, "the kernel cannot create the gate sandbox: refusing to run gates on the host");
  }
  // Production requires the filesystem sandbox. A network-only namespace is
  // not enough there: the checkout would still see the host filesystem.
  if (level === "net" && process.env.NODE_ENV === "production") {
    throw new GitError("gate_filesystem_isolation_required", 503, "production requires the filesystem sandbox; refusing to run gates with network-only isolation");
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "agentgit-gates-"));
  try {
    await checkoutCommit(opts.owner, opts.name, opts.commit, dir);
    const results: CommandResult[] = [];
    const byKey: Record<string, boolean> = { build: false, tests: false, lint: false };
    for (const key of COMMAND_KEYS) {
      const command = opts.commands[key];
      if (!command) continue;
      const result = await runCommand(dir, command, GATE_TIMEOUT_MS, level);
      results.push(result);
      byKey[key] = result.passed;
    }
    const configured = COMMAND_KEYS.filter((key) => Boolean(opts.commands[key]));
    const passed = configured.length > 0 && configured.every((key) => byKey[key]);
    return {
      status: passed ? "passed" : "failed",
      isolation: level,
      build: byKey.build,
      testsPass: byKey.tests,
      lintClean: byKey.lint,
      durationMs: Date.now() - started,
      results,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Run the gates for a commit and persist the verdict. */
export async function recordGateRun(opts: {
  repo: { id: string; owner: string; name: string; gateCommands: string };
  commit: string;
  pullId?: number | null;
}): Promise<{ run: Awaited<ReturnType<typeof db.gateRun.create>>; verdict: GateVerdict }> {
  const commands = parseGateCommands(opts.repo.gateCommands);
  if (!gateCommandsConfigured(commands)) throw new GitError("gates_not_configured", 409);
  const verdict = await runCommitGates({ owner: opts.repo.owner, name: opts.repo.name, commit: opts.commit, commands });
  const run = await db.gateRun.create({
    data: {
      repoId: opts.repo.id,
      commit: opts.commit,
      pullId: opts.pullId ?? null,
      configDigest: gateConfigDigest(commands),
      status: verdict.status,
      build: verdict.build,
      testsPass: verdict.testsPass,
      lintClean: verdict.lintClean,
      verdictJson: JSON.stringify(verdict),
      durationMs: verdict.durationMs,
    },
  });
  return { run, verdict };
}

/** The latest gate run recorded for one commit, if any. */
export async function latestGateRun(repoId: string, commit: string) {
  return db.gateRun.findFirst({ where: { repoId, commit }, orderBy: { createdAt: "desc" } });
}
