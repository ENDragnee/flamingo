import type { Key } from "../keys/keys";

/** Who is holding an editing claim, as much as anyone else may be told. */
export interface LeaseHolder {
  userId: string;
  /**
   * A display name, so a banner can say *"Getu is editing this"* without a
   * second round trip.
   *
   * The caller decides what goes here and the caller is responsible for it
   * being something the *reader* may see — this package stores a string and
   * has no way to ask. In practice that is a name every member of the
   * organization can already read from the member list.
   */
  displayName?: string;
}

export interface LeaseState {
  holder: LeaseHolder;
  /** Epoch milliseconds. A client treats this as a value it re-reads. */
  expiresAt: number;
  /**
   * Epoch milliseconds the claim was **first** taken, across renewals and
   * same-holder re-acquisitions — so it measures one editing session.
   *
   * Absent on a lease written before this field existed, which is an ordinary
   * state for the length of one deploy and reads as *unknown* rather than as
   * *now*: a caller measuring held time must skip it, not report zero.
   */
  acquiredAt?: number;
}

export type LeaseResult =
  /** Acquired. `token` is returned **only to the holder**. */
  | {
      acquired: true;
      token: string;
      expiresAt: number;
      /** Epoch milliseconds the claim was first taken. See `LeaseState`. */
      acquiredAt: number;
    }
  /**
   * Held by someone else, with as much about them as the caller may be shown.
   *
   * Distinct from a failure: `acquire` fails closed to `{ acquired: false,
   * holder: null }`, which reads as "no lease" and, given that the revision is
   * what protects the write, degrades to "no editing banner" rather than to
   * "unsafe write".
   */
  | { acquired: false; holder: LeaseState | null };

/**
 * An advisory editing claim.
 *
 * **A different contract from `LockManager`, deliberately, and it does not
 * replace it.** `LockManager` answers *"may I proceed?"* — best-effort
 * de-duplication of work another replica is already doing — and it is correct
 * for that: `acquire` only, `null` for both "held elsewhere" and "Redis could
 * not answer", no holder identity. A lease must answer a second question,
 * *"who holds this, and until when?"*, which is why it is a sibling rather
 * than a widening.
 *
 * **It is advice, and the revision is safety.** `If-Match` optimistic
 * concurrency is the only thing between two writers, and it has to be: this
 * lives in Redis, `REDIS_ENABLED` defaults to `false`, and a write-safety
 * mechanism that lives in an optional component is not a write-safety
 * mechanism. What a lease buys is that an interface can grey out a form
 * *before* someone has typed for ten minutes into a conflict, and that a
 * non-holder's save can be refused as policy (`423 Locked`) — with the
 * revision check running regardless, so the refusal being unavailable changes
 * nothing about correctness.
 *
 * **Expiry is discovered, not announced.** There is no `expired` event here
 * and there must not be: publishing one would require something to be watching
 * the key expire, and the thing that would watch it is exactly the thing that
 * is optional. A client treats lease state as a TTL'd value it re-reads — on
 * reconnect, on a timer, and before enabling a form.
 */
export interface LeaseManager {
  /**
   * Takes the claim, or reports who has it.
   *
   * `SET key <token> NX PX ttl` with the holder stored beside it, in one
   * script, so a holder can never exist without the metadata that names them.
   * Re-acquiring a lease this holder already owns **extends** it rather than
   * refusing, because the alternative is a UI that loses its own claim on a
   * reconnect it initiated.
   */
  acquire(key: Key, input: { holder: LeaseHolder; ttlMs: number }): Promise<LeaseResult>;
  /**
   * Compare-and-extend, one call. `false` when the token no longer holds it.
   *
   * `false` is the signal a client acts on: it lost the claim, so it must stop
   * presenting itself as the holder and re-read.
   */
  renew(key: Key, token: string, ttlMs: number): Promise<boolean>;
  /**
   * Compare-and-delete. **Never releases a lease someone else now holds** — a
   * bare `DEL` after an expiry releases the next person's claim, which is the
   * classic way a lock "works" in tests and silently stops excluding anything.
   */
  release(key: Key, token: string): Promise<void>;
  /**
   * The current holder and expiry, or `null`.
   *
   * Fails closed to `null`, which is "nobody is editing" — and given that the
   * revision is what protects the write, that degrades to a missing banner
   * rather than to a lost update.
   */
  read(key: Key): Promise<LeaseState | null>;
}
