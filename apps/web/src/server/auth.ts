import { createAuth, createSessionAuthenticator, type AccountPrincipal } from "@waldo/auth/server";
import { createGuard } from "@waldo/authz";
import { createCapabilityAuthorizer } from "@waldo/capabilities";
import { STAFF_ROLES, type FeatureFlagKey, type StaffRole } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { nextCookies } from "better-auth/next-js";
import { env } from "@/env";
import { audit } from "./audit";
import { db } from "./db";
import { enabledFlags } from "./feature-flags";
import { auditRequestFrom } from "./request";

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
  onSignInFailed: ({ email, reason, headers }) =>
    audit.record({
      action: "auth.sign-in-failed",
      target: { type: "session" },
      actor: { label: email },
      category: "security",
      outcome: "denied",
      severity: "warning",
      metadata: { reason },
      request: auditRequestFrom(headers),
      delivery: "buffered",
    }),
});

/** A signed-in staff member, with the feature flags that are on for them. */
export type StaffPrincipal = AccountPrincipal<StaffRole> & { flags: ReadonlySet<FeatureFlagKey> };

const sessionPrincipal = createSessionAuthenticator(auth, STAFF_ROLES);

/**
 * The one authentication and authorization handler (`@waldo/authz`): reads
 * the session from the database on every call, evaluates the caller's
 * feature flags, then checks the capability policies, where a flag that is
 * off refuses its capabilities. It runs in this process; there is no policy
 * server beside the app. Every refusal is written to the audit log.
 */
export const guard = createGuard<StaffPrincipal>({
  authenticate: async (headers) => {
    const principal = await sessionPrincipal(headers);
    if (!principal) return null;
    return {
      ...principal,
      flags: await enabledFlags({ userId: principal.id, roles: principal.roles }),
    };
  },
  authorizer: createCapabilityAuthorizer({
    flagsOf: (principal) => (principal as StaffPrincipal).flags,
  }),
  onDenied: ({ principal, resource, decision, headers }) =>
    audit.record({
      action: "auth.denied",
      target: {
        type: "request",
        id: resource.id ?? null,
        label: `${decision.kind}.${decision.action}`,
      },
      actor: { id: principal.id, label: principal.name },
      category: "security",
      outcome: "denied",
      severity: "warning",
      metadata: {
        kind: decision.kind,
        action: decision.action,
        reason: decision.reason,
        rule: decision.rule ?? null,
      },
      request: { ...auditRequestFrom(headers), sessionId: principal.sessionId },
      delivery: "buffered",
    }),
});
