import type { Key } from "../keys/keys";

export interface RateLimitOptions {
  /** Window length. The counter expires with it. */
  windowMs: number;
  /** Requests allowed per window. */
  limit: number;
  /**
   * How long to refuse a subject that exceeded the limit, beyond the window
   * itself. Zero means "refuse until the window rolls over", which is what a
   * blunt DoS budget wants; a credential budget wants a real block.
   */
  blockMs?: number;
}

export interface RateLimitVerdict {
  allowed: boolean;
  /** Hits recorded in this window, including this one. */
  count: number;
  remaining: number;
  /** Until the window (or the block, when blocked) expires. */
  resetAfterMs: number;
  blocked: boolean;
  /**
   * True when Redis could not answer and the in-process fallback decided.
   *
   * This is a security signal, not a performance one: it means the budget is
   * being enforced per replica again. Alert on it.
   */
  degraded: boolean;
}

export interface RateLimiter {
  hit(key: Key, options: RateLimitOptions): Promise<RateLimitVerdict>;
  /** Clears a subject's counter and any block. */
  reset(key: Key): Promise<void>;
}
