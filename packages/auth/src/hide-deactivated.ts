import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { safely, type OnSignInFailed } from "./sign-in-failures";

/**
 * Better Auth's response to a wrong email or password. A deactivated account
 * gets exactly this, so a sign-in attempt cannot tell a banned account from a
 * wrong password. The tests compare it with the real wrong-password response,
 * so an upgrade that changes it fails there.
 */
export const INVALID_CREDENTIALS = {
  message: "Invalid email or password",
  code: "INVALID_EMAIL_OR_PASSWORD",
} as const;

/**
 * The admin plugin answers a banned account's sign-in with 403 `BANNED_USER`
 * (its message is configurable, but its status and code are not). This
 * refuses a banned account before sign-in runs, with the wrong-password
 * response. It hashes the typed password first, as Better Auth does for an
 * unknown email, so the reply takes about as long as a real wrong password.
 */
export function hideDeactivatedAccounts(onFailed?: OnSignInFailed): BetterAuthPlugin {
  return {
    id: "hide-deactivated-accounts",
    hooks: {
      before: [
        {
          matcher: (context) => context.path === "/sign-in/email",
          handler: createAuthMiddleware(async (context) => {
            const body = context.body as { email?: unknown; password?: unknown } | undefined;
            if (typeof body?.email !== "string" || typeof body.password !== "string") return;
            const found = await context.context.internalAdapter.findUserByEmail(
              body.email.toLowerCase(),
            );
            const user = found?.user as
              | { banned?: boolean | null; banExpires?: Date | null }
              | undefined;
            const banned =
              user?.banned === true && (!user.banExpires || user.banExpires.getTime() > Date.now());
            if (!banned) return;
            await context.context.password.hash(body.password);
            await safely(onFailed, {
              email: body.email.toLowerCase(),
              reason: "deactivated",
              headers: context.headers ?? new Headers(),
            });
            throw new APIError("UNAUTHORIZED", { ...INVALID_CREDENTIALS });
          }),
        },
      ],
    },
  };
}
