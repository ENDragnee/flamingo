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

/** The guard is optional so the OpenAPI document can be built without one. */
function configured<P extends Principal, Key extends string>(
  guard: Guard<P, Key> | undefined,
): Guard<P, Key> {
  if (!guard) throw new ApiProblem("unavailable", "Sign-in is not configured");
  return guard;
}
