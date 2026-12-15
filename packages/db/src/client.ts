import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export type Db = PrismaClient;

export interface CreateDbOptions {
  /** A direct Postgres URL (`postgres://` or `postgresql://`), not a `prisma://` one. */
  url: string;
  /** Connections in this process's pool. Keep it small on serverless hosts. */
  poolMax?: number;
  /** How long an idle pooled connection stays open, in milliseconds. */
  idleTimeoutMillis?: number;
}

/**
 * Creates a Prisma client over a `pg` pool through `@prisma/adapter-pg` (no
 * Rust query engine). Settings come from the caller, never from
 * `process.env`: the app passes its validated server env.
 *
 * The pool opens connections on first query and closes idle ones, so the
 * client works the same on a VPS, shared hosting or a serverless function.
 * Call `db.$disconnect()` in scripts and tests when done.
 */
export function createDb({ url, poolMax = 10, idleTimeoutMillis = 10_000 }: CreateDbOptions): Db {
  if (url.startsWith("prisma://") || url.startsWith("prisma+postgres://")) {
    throw new Error(
      "createDb needs a direct Postgres URL; the pg adapter cannot use a prisma:// URL.",
    );
  }
  const adapter = new PrismaPg({ connectionString: url, max: poolMax, idleTimeoutMillis });
  return new PrismaClient({ adapter });
}
