import { createAuth, createSessionAuthenticator, type AccountPrincipal } from "@waldo/auth/server";
import { createGuard } from "@waldo/authz";
import { createCapabilityAuthorizer } from "@waldo/capabilities";
import { STAFF_ROLES, type StaffRole } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { nextCookies } from "better-auth/next-js";
import { env } from "@/env";
import { db } from "./db";

/**
 * Flamingo's staff sign-in (DEC-0015, EPIC-01/D2): Better Auth through
 * `@waldo/auth`, with Flamingo's values. Sessions last 12 hours from sign-in
 * and never extend. Only admin manages accounts. `nextCookies()` lets Server
 * Actions set the session cookie; it is added here because packages do not
 * import Next.
 */
export const auth = createAuth<StaffRole>({
  prisma: db,
  config: {
    secret: env.BETTER_AUTH_SECRET,
    baseUrl: env.BETTER_AUTH_URL,
    trustedOrigins: [],
    sessionExpirySeconds: 12 * 60 * 60,
    minPasswordLength: 8,
    rateLimit: {
      enabled: env.NODE_ENV === "production",
      default: { windowSeconds: 60, max: 100 },
      credentials: { windowSeconds: 60, max: 10 },
    },
    useSecureCookies: env.NODE_ENV === "production",
  },
  roles: STAFF_ROLES,
  managerRoles: ["admin"],
  // Staff management always names the role; this applies only if a call leaves it out.
  defaultRole: "waiter",
  generateId: newId,
  userFields: {
    mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
  },
  plugins: [nextCookies()],
});

export type StaffPrincipal = AccountPrincipal<StaffRole>;

/**
 * The one authentication and authorization handler (`@waldo/authz`): reads
 * the session from the database on every call, then checks the capability
 * policies. It runs in this process; there is no policy server beside the app.
 */
export const guard = createGuard<StaffPrincipal>({
  authenticate: createSessionAuthenticator(auth, STAFF_ROLES),
  authorizer: createCapabilityAuthorizer(),
});
