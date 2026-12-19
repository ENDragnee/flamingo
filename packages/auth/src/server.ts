import type { Authenticate, Principal } from "@waldo/authz";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin } from "better-auth/plugins/admin";
import type { DBFieldAttribute } from "better-auth/db";
import { createAccountAccess } from "./access";
import { AUTH_BASE_PATH } from "./constants";
import { hideDeactivatedAccounts, INVALID_CREDENTIALS } from "./hide-deactivated";
import { reportSignInFailures, type OnSignInFailed, type SignInFailure } from "./sign-in-failures";

export { AUTH_BASE_PATH, INVALID_CREDENTIALS };
export type { OnSignInFailed, SignInFailure };

/** One rate-limit budget: at most `max` requests per `windowSeconds`. */
export interface AuthRateLimitRule {
  windowSeconds: number;
  max: number;
}

/**
 * Settings the app supplies. None has a default here, so a reusing app
 * decides each one (DEC-0023).
 */
export interface AuthConfig {
  /** At least 32 random characters. Signs cookies and tokens. */
  secret: string;
  /** The app's public origin, such as `https://venue.example`. */
  baseUrl: string;
  /** Origins allowed to call the auth endpoints besides `baseUrl`. */
  trustedOrigins: readonly string[];
  /**
   * How long a session lasts from sign-in. Sessions never extend: there is
   * no refresh, so a session ends this long after it began.
   */
  sessionExpirySeconds: number;
  minPasswordLength: number;
  /** The default budget, and the stricter one for sign-in and password changes. */
  rateLimit: { enabled: boolean; default: AuthRateLimitRule; credentials: AuthRateLimitRule };
  /** `true` in production. Secure cookies need HTTPS. */
  useSecureCookies: boolean;
}

/**
 * Shared storage for rate-limit counters, such as Redis. Without it, counters
 * live in this process, which is right for one instance. `consume` must count
 * and check in one atomic step (Better Auth 1.7 dropped separate get and set).
 */
export interface AuthRateLimitStore {
  consume(
    key: string,
    rule: { window: number; max: number },
  ): Promise<{ allowed: boolean; retryAfter: number | null }>;
}

export interface CreateAuthOptions<Role extends string> {
  /** A Prisma client whose schema has the User, Session, Account and Verification models. */
  prisma: Parameters<typeof prismaAdapter>[0];
  config: AuthConfig;
  /** Every role an account can have. */
  roles: readonly Role[];
  /** Roles that may use the admin endpoints: create, ban, set role, set password. */
  managerRoles: readonly Role[];
  /** The role given when a create-user call names none. */
  defaultRole: Role;
  /** Makes ids for new auth rows. Must match the id columns, for example UUID v7. */
  generateId: () => string;
  /** Extra user columns the app owns, such as a forced password change flag. */
  userFields?: Record<string, DBFieldAttribute>;
  rateLimitStore?: AuthRateLimitStore;
  /** App-level plugins, such as Next's `nextCookies()`, which packages cannot import. */
  plugins?: BetterAuthPlugin[];
  /**
   * Called for each refused email sign-in (wrong password, unknown email or
   * deactivated account), for the app's audit log. Never given the password.
   */
  onSignInFailed?: OnSignInFailed;
}

function budget(rule: AuthRateLimitRule) {
  return { window: rule.windowSeconds, max: rule.max };
}

/**
 * Better Auth for staff accounts: email and password with public sign-up
 * off, database sessions with no cookie cache (so a ban or revocation takes
 * effect on the next request), sessions that never extend, and the admin
 * plugin for creating, banning and resetting accounts. A banned account's
 * sign-in gets the wrong-password response. Framework-free: the
 * app mounts `auth.handler` and adds its own framework plugins.
 *
 * Do not pass Better Auth's `secondaryStorage`: when it is set, sessions move
 * out of Postgres. Shared rate-limit counters go through `rateLimitStore`.
 */
export function createAuth<Role extends string>(options: CreateAuthOptions<Role>) {
  const { config } = options;
  if (config.secret.length < 32) throw new Error("Auth secret must be at least 32 characters");
  if (!options.roles.includes(options.defaultRole)) {
    throw new Error(`Default role "${options.defaultRole}" is not one of the roles`);
  }
  const access = createAccountAccess({ roles: options.roles, managerRoles: options.managerRoles });

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseUrl,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: [...config.trustedOrigins],
    database: prismaAdapter(options.prisma, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      minPasswordLength: config.minPasswordLength,
    },
    session: {
      expiresIn: config.sessionExpirySeconds,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    user: { additionalFields: options.userFields ?? {} },
    rateLimit: {
      enabled: config.rateLimit.enabled,
      window: config.rateLimit.default.windowSeconds,
      max: config.rateLimit.default.max,
      customRules: {
        "/sign-in/**": budget(config.rateLimit.credentials),
        "/change-password": budget(config.rateLimit.credentials),
        "/admin/set-user-password": budget(config.rateLimit.credentials),
      },
      ...(options.rateLimitStore
        ? { customStorage: options.rateLimitStore }
        : { storage: "memory" as const }),
    },
    advanced: {
      useSecureCookies: config.useSecureCookies,
      database: { generateId: () => options.generateId() },
    },
    plugins: [
      admin({
        ac: access.ac,
        roles: access.roles,
        adminRoles: access.adminRoles,
        defaultRole: options.defaultRole,
        bannedUserMessage: INVALID_CREDENTIALS.message,
      }),
      hideDeactivatedAccounts(options.onSignInFailed),
      ...(options.onSignInFailed ? [reportSignInFailures(options.onSignInFailed)] : []),
      ...(options.plugins ?? []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** The signed-in account, as `@waldo/authz` sees it. */
export interface AccountPrincipal<Role extends string = string> extends Principal<Role> {
  email: string;
  name: string;
  sessionId: string;
  /** Extra user columns, as declared in `userFields`. */
  attributes: Readonly<Record<string, unknown>>;
}

/**
 * Reads the session from the request headers (cookie) and returns the
 * account as a principal, or `null`. The session is looked up in the
 * database on every call, so deactivation is always current. Banned
 * accounts are refused even if a session somehow survives.
 */
export function createSessionAuthenticator<Role extends string>(
  auth: { api: { getSession(input: { headers: Headers }): Promise<unknown> } },
  roles: readonly Role[],
): Authenticate<AccountPrincipal<Role>> {
  return async (headers) => {
    const result = (await auth.api.getSession({ headers })) as {
      session: { id: string };
      user: {
        id: string;
        email: string;
        name: string;
        role?: string | null;
        banned?: boolean | null;
      } & Record<string, unknown>;
    } | null;
    if (!result || result.user.banned) return null;
    const role = result.user.role;
    if (!role || !(roles as readonly string[]).includes(role)) return null;
    const { id, email, name, role: _role, banned: _banned, ...attributes } = result.user;
    return { id, email, name, sessionId: result.session.id, roles: [role as Role], attributes };
  };
}
