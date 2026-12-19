import type { Guard, Principal } from "@waldo/authz";
import type { EffectiveFlag } from "@waldo/feature-flags";
import { systemClock, type Clock } from "@waldo/shared";

/**
 * What the API needs from the outside world. The app builds it once from
 * its settings; tests pass fakes. Later epics add the database, Redis,
 * realtime and payments here.
 */
export interface ApiDeps {
  clock: Clock;
  /**
   * Answers every `/api/auth/*` request: sign-in, sign-out, sessions and
   * the admin account calls. The app passes its Better Auth `auth.handler`.
   * Without it, those paths answer `not_found`.
   */
  authHandler?: (request: Request) => Promise<Response>;
  /** Authenticates and authorizes `/api/v1` requests (`@waldo/authz`). */
  guard?: Guard<Principal>;
  /** Evaluates every declared flag for a principal (`@waldo/feature-flags`). */
  featureFlags?: { effective(principal: Principal): Promise<EffectiveFlag[]> };
}

export const defaultDeps: ApiDeps = { clock: systemClock };
