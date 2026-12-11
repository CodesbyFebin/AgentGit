/**
 * agentgit.receipt.v1 — evidence bound to real Git objects.
 *
 * On every successful push we record, for each updated ref:
 *   - sha256 of the raw commit object   (re-hashable from the repo itself)
 *   - the tree hash
 *   - sha256 of the binary diff against the previous head
 *   - a canonical JSON body signed with the repository's Ed25519 key
 *
 * Verification re-reads the commit from disk and checks both the digest and
 * the signature, so rewriting history or editing the row is detectable.
 */
import { createHash, sign, verify } from "node:crypto";
import { db } from "@/lib/db";
import { commitObject, diffDigest, treeOf } from "@/lib/git/store";

export const RECEIPT_SCHEMA = "agentgit.receipt.v1";

export interface ReceiptBody {
  schema: string;
  repository: string;
  ref: string;
  old_commit: string | null;
  commit: string;
  commit_sha256: string;
  tree_hash: string;
  diff_digest: string;
  author: string | null;
  email: string | null;
  timestamp: string;
  previous_receipt: string | null;
}

/** Stable JSON: keys sorted, so signatures survive serialisation. */
export function canonicalJson(value: unknown): string {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, walk(x)])
      );
    }
    return v;
  };
  return JSON.stringify(walk(value));
}

export async function recordPushReceipts(opts: {
  repoId: string;
  owner: string;
  name: string;
  before: Map<string, string>;
  after: Map<string, string>;
}) {
  const repo = await db.gitRepo.findUnique({ where: { id: opts.repoId } });
  if (!repo?.privateKeyPem || !repo.publicKeyPem) return [];

  const previous = await db.gitReceipt.findFirst({
    where: { repoId: repo.id },
    orderBy: { createdAt: "desc" },
    select: { commitSha256: true },
  });

  const created: Awaited<ReturnType<typeof db.gitReceipt.create>>[] = [];
  for (const [ref, newSha] of opts.after) {
    if (!ref.startsWith("refs/heads/")) continue;
    const oldSha = opts.before.get(ref) ?? null;
    if (oldSha === newSha) continue;

    const raw = await commitObject(opts.owner, opts.name, newSha);
    const commitSha256 = createHash("sha256").update(raw).digest("hex");
    const treeHash = await treeOf(opts.owner, opts.name, newSha);
    const digest = await diffDigest(opts.owner, opts.name, oldSha, newSha);

    const header = raw.toString("utf8").split("\n\n")[0];
    const authorLine = header.split("\n").find((l) => l.startsWith("author ")) ?? "";
    const m = /^author (.*) <(.*)> (\d+)/.exec(authorLine);
    const timestamp = m?.[3] ? new Date(Number(m[3]) * 1000).toISOString() : new Date().toISOString();

    const body: ReceiptBody = {
      schema: RECEIPT_SCHEMA,
      repository: `${opts.owner}/${opts.name}`,
      ref,
      old_commit: oldSha,
      commit: newSha,
      commit_sha256: commitSha256,
      tree_hash: treeHash,
      diff_digest: digest,
      author: m?.[1] ?? null,
      email: m?.[2] ?? null,
      timestamp,
      previous_receipt: previous?.commitSha256 ?? null,
    };
    const json = canonicalJson(body);
    const signature = sign(null, Buffer.from(json, "utf8"), repo.privateKeyPem).toString("base64");

    const row = await db.gitReceipt.create({
      data: {
        repoId: repo.id,
        ref,
        oldCommit: oldSha,
        newCommit: newSha,
        commitSha256,
        treeHash,
        diffDigest: digest,
        authorName: body.author,
        authorEmail: body.email,
        receiptJson: json,
        signature,
        publicKey: repo.publicKeyPem,
      },
    });
    created.push(row);
  }
  return created;
}

export interface VerifyOutcome {
  id: string;
  commit: string;
  signatureValid: boolean;
  commitMatchesRepo: boolean;
  verified: boolean;
  reasons: string[];
}

/** Verify a stored receipt against the live repository. */
export async function verifyReceipt(repoId: string, id: string): Promise<VerifyOutcome | null> {
  const row = await db.gitReceipt.findUnique({ where: { id, repoId }, include: { repo: true } });
  if (!row) return null;
  const reasons: string[] = [];

  let signatureValid = false;
  try {
    signatureValid = verify(
      null,
      Buffer.from(row.receiptJson, "utf8"),
      row.publicKey,
      Buffer.from(row.signature, "base64")
    );
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) reasons.push("signature_invalid");

  let commitMatchesRepo = false;
  try {
    const raw = await commitObject(row.repo.owner, row.repo.name, row.newCommit);
    const digest = createHash("sha256").update(raw).digest("hex");
    commitMatchesRepo = digest === row.commitSha256;
  } catch {
    commitMatchesRepo = false;
  }
  if (!commitMatchesRepo) reasons.push("commit_digest_mismatch");

  // the stored JSON must still describe this row
  let bodyOk = false;
  try {
    const body = JSON.parse(row.receiptJson) as ReceiptBody;
    bodyOk = body.commit === row.newCommit && body.commit_sha256 === row.commitSha256 && body.schema === RECEIPT_SCHEMA;
  } catch {
    bodyOk = false;
  }
  if (!bodyOk) reasons.push("receipt_body_mismatch");

  return {
    id: row.id,
    commit: row.newCommit,
    signatureValid,
    commitMatchesRepo,
    verified: signatureValid && commitMatchesRepo && bodyOk,
    reasons,
  };
}

export async function listReceipts(repoId: string, limit = 50) {
  return db.gitReceipt.findMany({ where: { repoId }, orderBy: { createdAt: "desc" }, take: limit });
}
