-- RC3: receipt v2 — SHA-256 leaf + Ed25519 signature, alongside the v1 fields.
ALTER TABLE "Receipt" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Receipt" ADD COLUMN "sha256Leaf" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "prevSha256" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "ed25519Sig" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "signerKeyId" TEXT;
CREATE TABLE "SigningKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "algorithm" TEXT NOT NULL DEFAULT 'ed25519',
    "publicKeyPem" TEXT NOT NULL,
    "privateKeyPem" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiredAt" DATETIME
);
CREATE INDEX "SigningKey_ownerId_retiredAt_idx" ON "SigningKey"("ownerId", "retiredAt");
