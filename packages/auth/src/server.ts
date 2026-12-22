import type { Authenticate, Principal } from "@waldo/authz";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin } from "better-auth/plugins/admin";
import type { DBFieldAttribute } from "better-auth/db";
import { AUTH_BASE_PATH } from "./constants";
import { hideDeactivatedAccounts, INVALID_CREDENTIALS } from "./hide-deactivated";
import { passwordChanges, PASSWORD_UNCHANGED, type OnPasswordChanged } from "./password-changes";
import { reportSignInFailures, type OnSignInFailed, type SignInFailure } from "./sign-in-failures";

export { AUTH_BASE_PATH, INVALID_CREDENTIALS, PASSWORD_UNCHANGED };
/** Hashes a password the way sign-in checks it, for scripts that write an account directly. */
export { hashPassword } from "better-auth/crypto";
export type { OnPasswordChanged, OnSignInFailed, SignInFailure };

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

export interface CreateAuthOptions {
  /** A Prisma client whose schema has the User, Session, Account and Verification models. */
  prisma: Parameters<typeof prismaAdapter>[0];
  config: AuthConfig;
  /** The role given when a create-user call names none. */
  defaultRole: string;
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
  /**
   * Called after someone changes their own password, for example to clear a
   * forced-change flag. Changing it to the same password is refused.
   */
  onPasswordChanged?: OnPasswordChanged;
}

function budget(rule: AuthRateLimitRule) {
  return { window: rule.windowSeconds, max: rule.max };
}

/**
 * Better Auth for staff accounts: email and password with public sign-up
 * off, database sessions with no cookie cache (so a ban or revocation takes
 * effect on the next request), sessions that never extend, and the admin
 * plugin's account columns and calls. A banned account's sign-in gets the
 * wrong-password response. Framework-free: the app mounts `auth.handler` and
 * adds its own framework plugins.
 *
 * The admin plugin's endpoints are not served over HTTP. The app decides who
 * manages accounts with its own roles, which the plugin does not know, so
 * account management goes through the app's use cases.
 *
 * Do not pass Better Auth's `secondaryStorage`: when it is set, sessions move
 * out of Postgres. Shared rate-limit counters go through `rateLimitStore`.
 */
export function createAuth(options: CreateAuthOptions) {
  const { config } = options;
  if (config.secret.length < 32) throw new Error("Auth secret must be at least 32 characters");
  // No `roles`: the plugin would refuse to create an account with a role it
  // was not told about, and the app's roles live in its database.
  const adminPlugin = admin({
    defaultRole: options.defaultRole,
    bannedUserMessage: INVALID_CREDENTIALS.message,
  });

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseUrl,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: [...config.trustedOrigins],
    disabledPaths: Object.values(adminPlugin.endpoints).map((endpoint) => endpoint.path),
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
      adminPlugin,
      hideDeactivatedAccounts(options.onSignInFailed),
      ...(options.onSignInFailed ? [reportSignInFailures(options.onSignInFailed)] : []),
      passwordChanges(options.onPasswordChanged),
      ...(options.plugins ?? []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** The signed-in account, before the app has looked up what its role may do. */
export interface SessionAccount {
  id: string;
  email: string;
  name: string;
  /** The role as stored; the app decides whether it still exists. */
  role: string;
  sessionId: string;
  /** Extra user columns, as declared in `userFields`. */
  attributes: Readonly<Record<string, unknown>>;
}

/**
 * Reads the session from the request headers (cookie) and passes the account
 * to `resolve`, which loads its role and returns the principal, or `null` to
 * refuse it. Session and role are read on every call, so deactivating an
 * account or editing its role applies to its next request. Banned accounts
 * are refused even if a session somehow survives.
 */
export function createSessionAuthenticator<P extends Principal>(
  auth: { api: { getSession(input: { headers: Headers }): Promise<unknown> } },
  resolve: (account: SessionAccount) => Promise<P | null>,
): Authenticate<P> {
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
    if (!result || result.user.banned || !result.user.role) return null;
    const { id, email, name, role, banned: _banned, ...attributes } = result.user;
    return resolve({ id, email, name, role, sessionId: result.session.id, attributes });
  };
}
