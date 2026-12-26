-- RC3.2: signing-key lifecycle and signed evidence fields on receipts.
ALTER TABLE "Receipt" ADD COLUMN "fence" INTEGER;
ALTER TABLE "Receipt" ADD COLUMN "gateRunId" TEXT;
ALTER TABLE "Receipt" ADD COLUMN "policyDigest" TEXT;
ALTER TABLE "SigningKey" ADD COLUMN "revokedAt" DATETIME;
