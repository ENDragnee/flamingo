import { AsyncLocalStorage } from "node:async_hooks";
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
 * The `withTx` call that code is running inside, found without passing it
 * along: what a callee may add to the transaction before it commits, and
 * what it may run once it has.
 */
export interface TxScope {
  /** The transaction itself. */
  readonly tx: Tx;
  /**
   * Runs `hook` as the transaction's last step, after the callback has
   * returned and before the commit, through the same `tx`. Its failure
   * rolls the whole transaction back.
   */
  beforeCommit(hook: (tx: Tx) => Promise<void>): void;
  /**
   * Runs `hook` once the transaction has committed, before `withTx` returns:
   * an async hook, such as clearing a cache, is awaited, so the caller's
   * answer follows it. Hooks run in the order they were added. A hook that
   * throws or rejects is reported, never rethrown.
   */
  afterCommit(hook: () => void | Promise<void>): void;
}

const scopes = new AsyncLocalStorage<TxScope>();

/** The scope of the `withTx` this code runs in, or `undefined` outside one. */
export function currentTx(): TxScope | undefined {
  return scopes.getStore();
}

/**
 * Runs `fn` in one interactive transaction: it commits when `fn` returns and
 * rolls back when it throws. A use case writes its rows and its audit entry
 * through the same `tx`, so they are saved together or not at all.
 *
 * Code called from `fn` may add hooks through `currentTx()`. They run when
 * `fn` returns a value, and are dropped when it throws (the transaction rolls
 * back) or returns a refusal (`{ ok: false }`, a `Result` error): a refusal
 * changed nothing, so nothing that follows a change runs.
 */
export async function withTx<T>(
  db: Db,
  fn: (tx: Tx) => Promise<T>,
  options: TxOptions = {},
): Promise<T> {
  const after: (() => void | Promise<void>)[] = [];
  let refused = false;
  const value = await db.$transaction(async (tx) => {
    const before: ((tx: Tx) => Promise<void>)[] = [];
    const scope: TxScope = {
      tx,
      beforeCommit: (hook) => void before.push(hook),
      afterCommit: (hook) => void after.push(hook),
    };
    const result = await scopes.run(scope, () => fn(tx));
    refused = isRefusal(result);
    if (!refused) for (const hook of before) await hook(tx);
    return result;
  }, options);
  if (!refused) {
    for (const hook of after) {
      try {
        await hook();
      } catch (error) {
        console.error("withTx: an after-commit hook failed", error);
      }
    }
  }
  return value;
}

/** A `Result` error: an object whose `ok` is `false`. */
function isRefusal(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { ok?: unknown }).ok === false;
}
