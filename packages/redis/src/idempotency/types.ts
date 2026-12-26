/** The answer kept for an idempotency key and sent again for a repeat. */
export interface IdempotentAnswer {
  status: number;
  body: string;
  contentType: string | null;
}

/** What `claim` found for a caller's key. */
export type IdempotencyClaim =
  /** No live answer: this request holds the key now, so it runs. */
  | { kind: "claimed" }
  /** The first request finished: send its answer again. */
  | { kind: "replay"; answer: IdempotentAnswer }
  /** The first request is still running. */
  | { kind: "in_progress" }
  /** The key was used for a different request. */
  | { kind: "mismatch" }
  /**
   * Redis could not answer (down, timed out, or disabled). Nothing was
   * claimed: the caller decides what an outage means, such as asking a
   * durable store instead.
   */
  | { kind: "unavailable" };

/**
 * Idempotency keys kept in Redis: the first answer to a request sent with a
 * key, replayed to a repeat of the same request until `expiresAt`.
 *
 * The same contract as a database-backed store (claim, complete, release),
 * so an app can put either behind one interface, plus `unavailable`. There
 * is no `deleteExpired`: every key carries its own expiry.
 */
export interface IdempotencyKeys {
  /**
   * Takes `(callerId, key)` for this request unless a live claim holds it.
   * One past `expiresAt`, or one still running that was claimed before
   * `staleBefore` (its request died), is taken over. Both are judged on the
   * caller's clock, not Redis's, so the rule is the same as the database's.
   */
  claim(input: {
    callerId: string;
    key: string;
    fingerprint: string;
    now: Date;
    expiresAt: Date;
    staleBefore: Date;
  }): Promise<IdempotencyClaim>;
  /** Stores the answer of the request that holds the key. `false` if Redis could not. */
  complete(input: {
    callerId: string;
    key: string;
    answer: IdempotentAnswer;
    now: Date;
  }): Promise<boolean>;
  /** Lets a running claim go without an answer, so a retry runs again. Never drops an answer. */
  release(input: { callerId: string; key: string }): Promise<boolean>;
}
