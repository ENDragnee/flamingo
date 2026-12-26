import { createAuth, createSessionAuthenticator } from "@waldo/auth/server";
import { createGuard, type DeniedEvent } from "@waldo/authz";
import {
  ADMIN_ROLE,
  createStaffAccess,
  PERMISSIONS,
  type PermissionKey,
  type StaffActor,
} from "@waldo/capabilities";
import { STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";
import { STAFF_ACCESS_RULES } from "@waldo/core/staff";
import { createRoleStore } from "@waldo/db";
import { newId } from "@waldo/shared";
import { nextCookies } from "better-auth/next-js";
import { env } from "@/env";
import { createAccessCache } from "./access-cache";
import { audit } from "./audit";
import { authRateLimitStore } from "./auth-rate-limit";
import { db } from "./db";
import { enabledFlags } from "./feature-flags";
import { redis } from "./redis";
import { auditRequestFrom } from "./request";

/**
 * Flamingo's staff sign-in (DEC-0015, EPIC-01/D2): Better Auth through
 * `@waldo/auth`, with Flamingo's values. Sessions last 12 hours from sign-in
 * and never extend. Accounts are managed by the staff use cases, not through
 * Better Auth's admin endpoints, which are not served. `nextCookies()` lets Server
 * Actions set the session cookie; it is added here because packages do not
 * import Next.
 */
export const auth = createAuth({
  prisma: db,
  config: {
    secret: env.BETTER_AUTH_SECRET,
    baseUrl: env.BETTER_AUTH_URL,
    trustedOrigins: [],
    sessionExpirySeconds: 12 * 60 * 60,
    minPasswordLength: STAFF_PASSWORD_MIN_LENGTH,
    rateLimit: {
      enabled: env.NODE_ENV === "production",
      default: { windowSeconds: 60, max: 100 },
      credentials: { windowSeconds: 60, max: 10 },
    },
    useSecureCookies: env.NODE_ENV === "production",
  },
  // Counters shared through Redis when it is on. Sessions stay in Postgres:
  // no `secondaryStorage` (ARCH-006 §2).
  rateLimitStore: authRateLimitStore(redis),
  // Staff management always names the role; this applies only if a call leaves it out.
  defaultRole: "waiter",
  generateId: newId,
  userFields: {
    mustChangePassword: { type: "boolean", required: false, defaultValue: false, input: false },
  },
  plugins: [nextCookies()],
  // The temporary password is gone, so the account may work again.
  onPasswordChanged: async ({ userId }) => {
    await db.user.update({ where: { id: userId }, data: { mustChangePassword: false } });
  },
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

/** A signed-in staff member with their role's grants and the flags on for them. */
export interface StaffPrincipal extends StaffActor {
  name: string;
  email: string;
  roleName: string;
  sessionId: string;
}

const roles = createRoleStore(db);
/** The role and flags the guard reads, cached in Redis; use cases clear them (`Ctx.cache`). */
export const accessCache = createAccessCache(redis);
const permissionKeys: ReadonlySet<string> = new Set(PERMISSIONS.map(({ key }) => key));
const reportedStaleGrants = new Set<string>();

/** A grant the code no longer declares does nothing; say so once, so it gets cleaned up. */
function reportStaleGrants(role: string, grants: readonly { permission: string }[]): void {
  for (const { permission } of grants) {
    const id = `${role} ${permission}`;
    if (permissionKeys.has(permission) || reportedStaleGrants.has(id)) continue;
    reportedStaleGrants.add(id);
    console.warn(`access: role "${role}" holds "${permission}", which no longer exists`);
  }
}

const authenticate = createSessionAuthenticator<StaffPrincipal>(auth, async (account) => {
  const [role, flags] = await Promise.all([
    accessCache.role(account.role, () => roles.find(account.role)),
    accessCache.flags(account.id, account.role, () =>
      enabledFlags({ userId: account.id, roles: [account.role] }),
    ),
  ]);
  if (!role) return null;
  reportStaleGrants(role.key, role.grants);
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    sessionId: account.sessionId,
    role: role.key,
    roleName: role.name,
    // Admin holds every permission in code, so no edit to the tables can lock it out.
    grants: role.key === ADMIN_ROLE ? "*" : role.grants,
    flags,
    mustChangePassword: account.attributes.mustChangePassword === true,
  };
});

/** The access check, with its rules. Use cases get it in their context. */
export const access = createStaffAccess(STAFF_ACCESS_RULES);

/**
 * Writes a refusal to the audit log as a buffered `auth.denied` entry, for
 * the guard and for the rules a use case checks (`contextFor`).
 */
export function recordDenied({
  principal,
  decision,
  resource,
  headers,
}: DeniedEvent<StaffPrincipal>): Promise<void> {
  return audit.record({
    action: "auth.denied",
    target: { type: "request", id: resource?.id ?? null, label: decision.permission },
    actor: { id: principal.id, label: principal.name },
    category: "security",
    outcome: "denied",
    severity: "warning",
    metadata: {
      permission: decision.permission,
      scope: decision.scope ?? null,
      module: decision.module ?? null,
      reason: decision.reason,
      rule: decision.rule ?? null,
    },
    request: { ...auditRequestFrom(headers), sessionId: principal.sessionId },
    delivery: "buffered",
  });
}

/**
 * The one authentication and authorization handler (`@waldo/authz`,
 * DEC-0028): on every call it reads the session from the database, and the
 * role with its grants and the caller's feature flags through the access
 * cache, which every write to them clears before it answers, so a change to
 * any of them applies to the next request. Every refusal is written to the
 * audit log.
 */
export const guard = createGuard<StaffPrincipal, PermissionKey>({
  authenticate,
  access,
  onDenied: recordDenied,
});
