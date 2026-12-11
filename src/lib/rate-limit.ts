import { createHash } from "node:crypto";
import { db } from "@/lib/db";

const WINDOW_SECONDS = 60;

export class RateLimitError extends Error {
  constructor(public retryAfter: number) {
    super("rate_limited");
  }
}

/** A bounded set of buckets for unauthenticated login identities. */
export function loginBucket(email: string): string {
  return createHash("sha256").update(email).digest("hex").slice(0, 3);
}

/** Atomically consume an allowance across instances sharing the SQLite DB. */
export async function consumeRateLimit(key: string, limit: number): Promise<void> {
  const seconds = Math.floor(Date.now() / 1000);
  const window = Math.floor(seconds / WINDOW_SECONDS);
  const updated = await db.$executeRaw`
    INSERT INTO "RateLimit" ("key", "window", "count") VALUES (${key}, ${window}, 1)
    ON CONFLICT("key") DO UPDATE SET
      "window" = excluded."window",
      "count" = CASE WHEN "RateLimit"."window" = excluded."window" THEN "RateLimit"."count" + 1 ELSE 1 END
    WHERE "RateLimit"."window" != excluded."window" OR "RateLimit"."count" < ${limit}
  `;
  if (!updated) throw new RateLimitError(WINDOW_SECONDS - (seconds % WINDOW_SECONDS));
}
