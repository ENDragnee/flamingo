import type { Guard, Principal } from "@waldo/authz";
import { createMiddleware } from "hono/factory";
import { ApiProblem } from "../errors";

export interface PrincipalVariables<P extends Principal = Principal> {
  principal: P;
}

/**
 * Requires a signed-in principal and puts it on `c.var.principal`. A signed-out
 * request ends here with 401 `unauthenticated` (through the app's error handler).
 */
export function requirePrincipal<P extends Principal, Key extends string>(
  guard: Guard<P, Key> | undefined,
) {
  return createMiddleware<{ Variables: PrincipalVariables<P> }>(async (c, next) => {
    c.set("principal", await configured(guard).requirePrincipal(c.req.raw.headers));
    await next();
  });
}

/**
 * Requires that the principal holds `permission`, before the request's body is
 * read. Use it for checks that need no record; rules about a record run in
 * the use case, which knows the record's attributes.
 */
export function requirePermission<P extends Principal, Key extends string>(
  guard: Guard<P, Key> | undefined,
  permission: Key,
  scope?: string,
) {
  return createMiddleware<{ Variables: PrincipalVariables<P> }>(async (c, next) => {
    const options = scope === undefined ? {} : { scope };
    c.set("principal", await configured(guard).authorize(c.req.raw.headers, permission, options));
    await next();
  });
}

/**
 * Requires that the principal holds a scoped `permission` in at least one of
 * `scopes`, before the request's body is read (EPIC-09/D10): for a route
 * whose record says its scope only once it is read. It checks the first
 * scope the principal's grants name, or the first of `scopes` when none
 * does, so a refusal is the guard's own decision (`not-granted`,
 * `module-off`), recorded once. The use case then checks the record's own
 * scope (DEC-0017).
 */
export function requirePermissionInAnyScope<P extends Principal, Key extends string>(
  guard: Guard<P, Key> | undefined,
  permission: Key,
  scopes: readonly [string, ...string[]],
) {
  return createMiddleware<{ Variables: PrincipalVariables<P> }>(async (c, next) => {
    const configuredGuard = configured(guard);
    const principal = await configuredGuard.requirePrincipal(c.req.raw.headers);
    const scope =
      scopes.find((candidate) => grantsIn(principal, permission, candidate)) ?? scopes[0];
    c.set("principal", await configuredGuard.authorize(c.req.raw.headers, permission, { scope }));
    await next();
  });
}

/** Whether the principal's role grants `permission` in `scope` (or in every scope). */
function grantsIn(principal: Principal, permission: string, scope: string): boolean {
  if (principal.grants === "*") return true;
  return principal.grants.some(
    (grant) => grant.permission === permission && (grant.scope == null || grant.scope === scope),
  );
}

/** The guard is optional so the OpenAPI document can be built without one. */
function configured<P extends Principal, Key extends string>(
  guard: Guard<P, Key> | undefined,
): Guard<P, Key> {
  if (!guard) throw new ApiProblem("unavailable", "Sign-in is not configured");
  return guard;
}
