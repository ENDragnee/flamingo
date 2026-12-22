import type { Access } from "./access";
import { AuthenticationError, AuthorizationError } from "./errors";
import type { AccessOptions, Decision, Principal } from "./model";

/**
 * Turns request headers into a principal, or `null` when there is no valid
 * session. The app supplies it: `@waldo/auth` provides one for Better Auth,
 * and tests pass a stub. It runs in this process, so no auth server or proxy
 * sits in front of the app.
 */
export type Authenticate<P extends Principal> = (headers: Headers) => Promise<P | null>;

export interface GuardOptions<P extends Principal, Key extends string> {
  authenticate: Authenticate<P>;
  access: Access<P, Key>;
  /**
   * Called for every refused `authorize`, before the error is thrown, so the
   * app can record it (an audit entry, a log line). It must not throw; an
   * error from it is ignored so the refusal still reaches the caller.
   */
  onDenied?: (event: DeniedEvent<P>) => void | Promise<void>;
}

export interface DeniedEvent<P extends Principal = Principal> extends AccessOptions {
  principal: P;
  decision: Decision;
  headers: Headers;
}

/**
 * One handler for every entry point (API routes, pages, webhooks, jobs):
 * authenticate from the request headers, then check the permission.
 */
export interface Guard<P extends Principal = Principal, Key extends string = string> {
  /** The principal, or `null` when signed out. */
  identify(headers: Headers): Promise<P | null>;
  /** The principal; throws `AuthenticationError` when signed out. */
  requirePrincipal(headers: Headers): Promise<P>;
  /**
   * The principal, once it holds `permission`. Throws `AuthenticationError`
   * when signed out and `AuthorizationError` when refused.
   */
  authorize(headers: Headers, permission: Key, options?: AccessOptions): Promise<P>;
}

export function createGuard<P extends Principal, Key extends string>(
  options: GuardOptions<P, Key>,
): Guard<P, Key> {
  const { authenticate, access, onDenied } = options;

  async function requirePrincipal(headers: Headers): Promise<P> {
    const principal = await authenticate(headers);
    if (!principal) throw new AuthenticationError();
    return principal;
  }

  return {
    identify: authenticate,
    requirePrincipal,
    async authorize(headers, permission, accessOptions = {}) {
      const principal = await requirePrincipal(headers);
      const decision = access.check(principal, permission, accessOptions);
      if (!decision.allowed) {
        try {
          await onDenied?.({ ...accessOptions, principal, decision, headers });
        } catch {
          // Recording a refusal must never turn it into a different error.
        }
        throw new AuthorizationError(decision);
      }
      return principal;
    },
  };
}
