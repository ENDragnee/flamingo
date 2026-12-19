import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";

/** A refused email sign-in, without the password. */
export interface SignInFailure {
  /** The email as typed, lowercased. */
  email: string;
  /** Why, for the record only; the caller always saw the same wrong-password response. */
  reason: "invalid-credentials" | "deactivated";
  headers: Headers;
}

export type OnSignInFailed = (failure: SignInFailure) => void | Promise<void>;

/**
 * Reports every refused `/sign-in/email` to the app, for its audit log. A
 * wrong password is seen after sign-in runs; a deactivated account is
 * reported by `hideDeactivatedAccounts`, which refuses it before. An error
 * from the callback is swallowed, so recording never changes the response.
 */
export function reportSignInFailures(onFailed: OnSignInFailed): BetterAuthPlugin {
  return {
    id: "report-sign-in-failures",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === "/sign-in/email",
          handler: createAuthMiddleware(async (context) => {
            const returned = context.context.returned;
            if (!isAPIError(returned) || returned.body?.code !== "INVALID_EMAIL_OR_PASSWORD")
              return;
            const email = (context.body as { email?: unknown } | undefined)?.email;
            if (typeof email !== "string") return;
            await safely(onFailed, {
              email: email.toLowerCase(),
              reason: "invalid-credentials",
              headers: context.headers ?? new Headers(),
            });
          }),
        },
      ],
    },
  };
}

export async function safely(
  onFailed: OnSignInFailed | undefined,
  failure: SignInFailure,
): Promise<void> {
  try {
    await onFailed?.(failure);
  } catch {
    // Recording a failure must never change the sign-in response.
  }
}
