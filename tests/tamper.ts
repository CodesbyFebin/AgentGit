/**
 * Tamper harness for tests/git-protocol.sh.
 *
 *   bun tests/tamper.ts <receiptId>          → flip one byte of the stored JSON
 *   bun tests/tamper.ts <receiptId> restore  → put the original bytes back
 *
 * Used to prove that verification detects an edited evidence row.
 */
import { db } from "../src/lib/db";

const [id, mode] = process.argv.slice(2);
if (!id) {
  console.error("usage: bun tests/tamper.ts <receiptId> [restore]");
  process.exit(2);
}

const row = await db.gitReceipt.findUnique({ where: { id } });
if (!row) {
  console.error("receipt not found");
  process.exit(1);
}

if (mode === "digest") {
  // break the commit binding only — the signature still covers the old value
  await db.gitReceipt.update({ where: { id }, data: { commitSha256: "0".repeat(64) } });
  console.log("digest-tampered");
} else if (mode === "restore") {
  const body = JSON.parse(row.receiptJson);
  await db.gitReceipt.update({ where: { id }, data: { receiptJson: JSON.stringify(body) } });
  console.log("restored");
} else {
  const body = JSON.parse(row.receiptJson);
  body.author = "Tampered Author";
  await db.gitReceipt.update({ where: { id }, data: { receiptJson: JSON.stringify(body) } });
  console.log("tampered");
}
await db.$disconnect();
