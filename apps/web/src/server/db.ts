import { createDb, type Db } from "@waldo/db";
import { env } from "@/env";

const globalForDb = globalThis as unknown as { flamingoDb?: Db };

/**
 * One Prisma client per process. In development, Next reloads modules on
 * every edit, so the client is kept on `globalThis` rather than opening a new
 * connection pool each time.
 */
export const db: Db =
  globalForDb.flamingoDb ?? createDb({ url: env.DATABASE_URL, poolMax: env.DATABASE_POOL_MAX });

if (env.NODE_ENV !== "production") globalForDb.flamingoDb = db;
