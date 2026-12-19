import type { Guard, Principal, Resource } from "@waldo/authz";
import { createMiddleware } from "hono/factory";

export interface PrincipalVariables<P extends Principal = Principal> {
  principal: P;
}

/**
 * Requires a signed-in principal and puts it on `c.var.principal`. A signed-out
 * request ends here with 401 `unauthenticated` (through the app's error handler).
 */
export function requirePrincipal<P extends Principal>(guard: Guard<P>) {
  return createMiddleware<{ Variables: PrincipalVariables<P> }>(async (c, next) => {
    c.set("principal", await guard.requirePrincipal(c.req.raw.headers));
    await next();
  });
}

/**
 * Requires that the principal may perform `action` on the resource the
 * request names. Use it for checks that need no record; record rules run in
 * the use case, which knows the record's attributes.
 */
export function requireAction<P extends Principal>(
  guard: Guard<P>,
  resource: Resource | ((c: { req: { param: (name: string) => string | undefined } }) => Resource),
  action: string,
) {
  return createMiddleware<{ Variables: PrincipalVariables<P> }>(async (c, next) => {
    const target = typeof resource === "function" ? resource(c) : resource;
    c.set("principal", await guard.authorize(c.req.raw.headers, target, action));
    await next();
  });
}
