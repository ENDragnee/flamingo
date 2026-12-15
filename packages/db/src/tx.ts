import type { Db } from "./client";
import type { Prisma } from "./generated/prisma/client";

/** The client handed to a `withTx` callback: every call runs in that transaction. */
export type Tx = Prisma.TransactionClient;

export interface TxOptions {
  /** Defaults to the database's (READ COMMITTED). Ask for Serializable only where a use case needs it. */
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** Milliseconds to wait for a connection from the pool. */
  maxWait?: number;
  /** Milliseconds the callback may run before the transaction is rolled back. */
  timeout?: number;
}

/**
 * Runs `fn` in one interactive transaction: it commits when `fn` returns and
 * rolls back when it throws. A use case writes its rows and its audit entry
 * through the same `tx`, so they are saved together or not at all.
 */
export function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>, options: TxOptions = {}): Promise<T> {
  return db.$transaction(fn, options);
}
