-- RC2: independent quality gates + monotonic lease fencing.
ALTER TABLE "Lease" ADD COLUMN "fence" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "GitRepo" ADD COLUMN "gateCommands" TEXT NOT NULL DEFAULT '';
CREATE TABLE "GateRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repoId" TEXT NOT NULL,
    "commit" TEXT NOT NULL,
    "pullId" INTEGER,
    "status" TEXT NOT NULL,
    "build" BOOLEAN NOT NULL DEFAULT false,
    "testsPass" BOOLEAN NOT NULL DEFAULT false,
    "lintClean" BOOLEAN NOT NULL DEFAULT false,
    "verdictJson" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "GateRun_repoId_commit_idx" ON "GateRun"("repoId", "commit");
