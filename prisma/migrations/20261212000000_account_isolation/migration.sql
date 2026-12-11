-- DropIndex
DROP INDEX "Repo_slug_key";

-- AlterTable
ALTER TABLE "Repo" ADD COLUMN "ownerId" TEXT;

-- AlterTable
ALTER TABLE "Receipt" ADD COLUMN "chainKey" TEXT;

-- CreateTable
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "window" INTEGER NOT NULL,
    "count" INTEGER NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Repo_ownerId_slug_key" ON "Repo"("ownerId", "slug");

-- CreateIndex
CREATE INDEX "Receipt_chainKey_id_idx" ON "Receipt"("chainKey", "id");

-- The old global chain and repositories remain in the database for offline review.
-- Their owners cannot be inferred reliably from the historical schema.
-- Clearing old cookies forces a fresh login and removes plaintext credentials.
DELETE FROM "Session" WHERE "token" NOT LIKE 'sha256:%';

-- Reduce automatically issued legacy keys. Explicitly configured user keys retain their scopes.
UPDATE "ApiKey" SET "scopes" = 'tasks:read,leases:write,receipts:write'
WHERE "agentId" IS NOT NULL AND "userId" IS NULL AND "name" LIKE '% · default';
