import type { Authorizer, Decision } from "./authorizer";
import { AuthenticationError, AuthorizationError } from "./errors";
import type { Principal, Resource } from "./policy";

/**
 * Turns request headers into a principal, or `null` when there is no valid
 * session. The app supplies it: `@waldo/auth` provides one for Better Auth,
 * and tests pass a stub. It runs in this process, so no auth server or proxy
 * sits in front of the app.
 */
export type Authenticate<P extends Principal> = (headers: Headers) => Promise<P | null>;

export interface GuardOptions<P extends Principal> {
  authenticate: Authenticate<P>;
  authorizer: Authorizer<P["roles"][number]>;
  /**
   * Called for every refused `authorize`, before the error is thrown, so the
   * app can record it (an audit entry, a log line). It must not throw; an
   * error from it is ignored so the refusal still reaches the caller.
   */
  onDenied?: (event: {
    principal: P;
    resource: Resource;
    decision: Decision;
    headers: Headers;
  }) => void | Promise<void>;
}

/**
 * One handler for every entry point (API routes, pages, webhooks, jobs):
 * authenticate from the request headers, then authorize against the policies.
 */
export interface Guard<P extends Principal> {
  /** The principal, or `null` when signed out. */
  identify(headers: Headers): Promise<P | null>;
  /** The principal; throws `AuthenticationError` when signed out. */
  requirePrincipal(headers: Headers): Promise<P>;
  /**
   * The principal, once it may perform `action` on `resource`. Throws
   * `AuthenticationError` when signed out and `AuthorizationError` when refused.
   */
  authorize(headers: Headers, resource: Resource, action: string): Promise<P>;
}

export function createGuard<P extends Principal>(options: GuardOptions<P>): Guard<P> {
  const { authenticate, authorizer, onDenied } = options;

  async function requirePrincipal(headers: Headers): Promise<P> {
    const principal = await authenticate(headers);
    if (!principal) throw new AuthenticationError();
    return principal;
  }

  return {
    identify: authenticate,
    requirePrincipal,
    async authorize(headers, resource, action) {
      const principal = await requirePrincipal(headers);
      const decision = authorizer.check(principal, resource, action);
      if (!decision.allowed) {
        try {
          await onDenied?.({ principal, resource, decision, headers });
        } catch {
          // Recording a refusal must never turn it into a different error.
        }
        throw new AuthorizationError(decision);
      }
      return principal;
    },
  };
}
