import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

/**
 * SQLite is a single writer. Without an explicit connection limit, two
 * concurrent interactive transactions (e.g. the two expireLeases() calls the
 * dashboard fires in parallel) wait on each other's locks until Prisma's
 * default 5 s socket timeout fires as P1008. One connection serialises them;
 * the longer timeout leaves room for a slow disk.
 */
function databaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  if (!raw.startsWith("file:")) return raw;
  if (raw.includes("socket_timeout=")) return raw;
  return `${raw}${raw.includes("?") ? "&" : "?"}socket_timeout=30&connection_limit=1`;
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(databaseUrl() ? { datasources: { db: { url: databaseUrl() as string } } } : {}),
    log: ['error', 'warn'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db