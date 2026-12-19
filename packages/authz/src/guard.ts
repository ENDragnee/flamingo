import type { Authorizer } from "./authorizer";
import { AuthenticationError } from "./errors";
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
  const { authenticate, authorizer } = options;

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
      authorizer.assert(principal, resource, action);
      return principal;
    },
  };
}
