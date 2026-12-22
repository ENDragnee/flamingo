import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";

export type OnPasswordChanged = (change: { userId: string }) => void | Promise<void>;

/** The refusal of a "new" password that is the current one. */
export const PASSWORD_UNCHANGED = {
  message: "Choose a password you are not using now",
  code: "PASSWORD_UNCHANGED",
} as const;

/**
 * Someone changing their own password (`/change-password`): refuses to keep
 * the same one, which would leave a temporary password in use, and reports a
 * successful change to the app.
 */
export function passwordChanges(onChanged?: OnPasswordChanged): BetterAuthPlugin {
  const matcher = (context: { path?: string }) => context.path === "/change-password";
  return {
    id: "password-changes",
    hooks: {
      before: [
        {
          matcher,
          handler: createAuthMiddleware(async (context) => {
            const body = context.body as
              | { currentPassword?: unknown; newPassword?: unknown }
              | undefined;
            if (body?.newPassword !== undefined && body.newPassword === body.currentPassword) {
              throw new APIError("BAD_REQUEST", { ...PASSWORD_UNCHANGED });
            }
          }),
        },
      ],
      after: [
        {
          matcher,
          handler: createAuthMiddleware(async (context) => {
            const returned = context.context.returned as { user?: { id?: string } } | undefined;
            if (isAPIError(returned) || !returned?.user?.id) return;
            await onChanged?.({ userId: returned.user.id });
          }),
        },
      ],
    },
  };
}
