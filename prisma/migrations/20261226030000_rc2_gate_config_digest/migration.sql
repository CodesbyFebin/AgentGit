-- RC2: bind each gate run to the exact gate configuration that produced it.
ALTER TABLE "GateRun" ADD COLUMN "configDigest" TEXT NOT NULL DEFAULT '';
