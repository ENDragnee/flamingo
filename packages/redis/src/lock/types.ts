import type { Key } from "../keys/keys";

export interface LockOptions {
  /**
   * How long the lock survives without an `extend`. Sized to the work, not to
   * the caller's optimism: the holder losing its lease mid-work is the failure
   * mode a fencing token exists to make detectable.
   */
  ttlMs: number;
}

export interface Lock {
  /**
   * Fencing token. Unique per acquisition, so a holder whose lease expired can
   * be recognised — and rejected — by anything downstream that records it.
   */
  readonly token: string;
  extend(ttlMs: number): Promise<boolean>;
  /** Compare-and-delete: never removes a lease someone else now holds. */
  release(): Promise<void>;
}

export interface LockManager {
  /**
   * `null` when the lock is held elsewhere **or** when Redis could not answer.
   *
   * Fail-closed to "no lock": the contract never hands out a lease it does not
   * hold. What that means is the caller's decision — skip the work, or do it
   * anyway because it is idempotent.
   *
   * Best-effort de-duplication, not consensus. This is a single-instance lock:
   * safe for "skip work another replica is already doing", not safe as the only
   * thing between two writers. For correctness-critical exclusion use a
   * Postgres advisory lock — the database is already the source of truth and
   * already in the transaction.
   */
  acquire(key: Key, options: LockOptions): Promise<Lock | null>;
}
