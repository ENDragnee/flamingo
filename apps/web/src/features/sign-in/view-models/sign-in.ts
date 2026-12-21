import { screensFor } from "@waldo/capabilities";
import { staffRoleSchema } from "@waldo/contracts";

/** The result of the last sign-in attempt: the message to show, if any. */
export interface SignInState {
  error: string | null;
}

export const INITIAL_SIGN_IN_STATE: SignInState = { error: null };

/** Wrong password, unknown email and deactivated account all read the same (staff-access spec). */
export const INCORRECT_CREDENTIALS = "Email or password is incorrect";
export const TOO_MANY_ATTEMPTS = "Too many sign-in attempts. Wait a minute, then try again.";
export const SERVER_UNREACHABLE = "Can't reach the server. Check the connection, then try again.";
export const SIGN_IN_FAILED = "Sign-in failed. Try again.";

/** Where a forced password change happens (FEATURE-0103, task 3.12). */
export const CHANGE_PASSWORD_PATH = "/change-password";

/** The parts of a Better Auth client error the form reads. */
export interface AuthErrorLike {
  status: number;
  code?: string | undefined;
}

/**
 * The message for a failed sign-in. A banned account answers exactly like a
 * wrong password (401 `INVALID_EMAIL_OR_PASSWORD`, ARCH-006 §2), so the form
 * never tells them apart. A malformed email (400 `INVALID_EMAIL`) reads the
 * same, so the message never says which field was wrong.
 */
export function signInErrorMessage(error: AuthErrorLike): string {
  if (error.status === 401) return INCORRECT_CREDENTIALS;
  if (error.code === "INVALID_EMAIL_OR_PASSWORD" || error.code === "INVALID_EMAIL") {
    return INCORRECT_CREDENTIALS;
  }
  if (error.status === 429) return TOO_MANY_ATTEMPTS;
  if (error.status === 0) return SERVER_UNREACHABLE;
  return SIGN_IN_FAILED;
}

/** The parts of the signed-in user that decide where they land. */
export interface SignedInUser {
  role?: string | null | undefined;
  mustChangePassword?: boolean | null | undefined;
}

/**
 * The first screen for a signed-in user (EPIC-01/D4): the change-password
 * screen while a temporary password is in use, otherwise the first screen
 * the role's permissions name. A role with no screen yet lands on `/`.
 *
 * The browser only picks where to go; every screen checks the session and
 * permission again on the server (EPIC-01/D3).
 */
export function landingPath(user: SignedInUser): string {
  if (user.mustChangePassword) return CHANGE_PASSWORD_PATH;
  const role = staffRoleSchema.safeParse(user.role);
  if (!role.success) return "/";
  return screensFor(role.data)[0]?.screen ?? "/";
}
