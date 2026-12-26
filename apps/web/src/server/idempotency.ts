import type { IdempotencyStore } from "@waldo/api";
import { createIdempotencyStore } from "@waldo/db";
import type { IdempotencyKeys } from "@waldo/redis";
import { db } from "./db";
import { redis } from "./redis";

/**
 * Where `idempotent()` keeps first answers (EPIC-03/D9): in Redis
 * (`{prefix}:{env}:idempotency:{sha256}`, 24 hours) when it is on, and in
 * the `IdempotencyKey` table when it is off, or for a request Redis could
 * not answer. Either way a repeat gets the first answer back.
 *
 * Redis answers `unavailable` when it is off (`createDisabledRedis`) or
 * down; that request is then claimed in Postgres, and its answer is stored
 * there too. A repeat sent once Redis is back looks in Redis only, so it can
 * run again: the price of an outage, not of normal running.
 */
export function createIdempotency(
  keys: () => IdempotencyKeys,
  durable: IdempotencyStore,
): IdempotencyStore {
  /** The requests in this process that Postgres holds, until they answer. */
  const durableClaims = new Set<string>();
  const id = (callerId: string, key: string) => JSON.stringify([callerId, key]);

  return {
    async claim(input) {
      const claim = await keys().claim(input);
      if (claim.kind !== "unavailable") return claim;
      const durableClaim = await durable.claim(input);
      if (durableClaim.kind === "claimed") durableClaims.add(id(input.callerId, input.key));
      return durableClaim;
    },
    async complete(input) {
      if (durableClaims.delete(id(input.callerId, input.key))) return durable.complete(input);
      await keys().complete(input);
    },
    async release(input) {
      if (durableClaims.delete(id(input.callerId, input.key))) return durable.release(input);
      await keys().release(input);
    },
    // Redis keys expire by themselves; rows in the table do not.
    deleteExpired: (now) => durable.deleteExpired(now),
  };
}

/** The app's store, on its one Redis client and its database. */
export const idempotency = createIdempotency(() => redis().idempotency, createIdempotencyStore(db));
