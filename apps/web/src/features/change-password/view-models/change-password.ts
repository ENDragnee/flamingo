import { STAFF_PASSWORD_MAX_LENGTH, STAFF_PASSWORD_MIN_LENGTH } from "@waldo/contracts";

/** What the form holds. */
export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** The result of the last attempt: the message to show, if any. */
export interface ChangePasswordState {
  error: string | null;
}

export const INITIAL_CHANGE_PASSWORD_STATE: ChangePasswordState = { error: null };

export const PASSWORDS_DIFFER = "The new passwords do not match";
export const TOO_SHORT = `Use at least ${STAFF_PASSWORD_MIN_LENGTH} characters`;
export const TOO_LONG = `Use at most ${STAFF_PASSWORD_MAX_LENGTH} characters`;
/** The same words as `PASSWORD_UNCHANGED` in `@waldo/auth`. */
export const SAME_PASSWORD = "Choose a password you are not using now";
export const CURRENT_PASSWORD_INCORRECT = "Current password is incorrect";
export const SESSION_ENDED = "Your session has ended. Sign in again.";
export const TOO_MANY_ATTEMPTS = "Too many attempts. Wait a minute, then try again.";
export const SERVER_UNREACHABLE = "Can't reach the server. Check the connection, then try again.";
export const CHANGE_FAILED = "Couldn't change the password. Try again.";

/** Where a changed password goes on to: the role's first screen (EPIC-01/D4). */
export const AFTER_CHANGE_PATH = "/start";

/**
 * What is wrong with the form before it is sent, or `null`. The server checks
 * the same rules again; this only saves a round trip.
 */
export function changeProblem({
  currentPassword,
  newPassword,
  confirmPassword,
}: PasswordChange): string | null {
  if (newPassword.length < STAFF_PASSWORD_MIN_LENGTH) return TOO_SHORT;
  if (newPassword.length > STAFF_PASSWORD_MAX_LENGTH) return TOO_LONG;
  if (newPassword !== confirmPassword) return PASSWORDS_DIFFER;
  if (newPassword === currentPassword) return SAME_PASSWORD;
  return null;
}

/** The parts of a Better Auth client error the form reads. */
export interface AuthErrorLike {
  status: number;
  code?: string | undefined;
}

/** The message for a change the server refused. */
export function changeErrorMessage(error: AuthErrorLike): string {
  switch (error.code) {
    case "INVALID_PASSWORD":
      return CURRENT_PASSWORD_INCORRECT;
    case "PASSWORD_UNCHANGED":
      return SAME_PASSWORD;
    case "PASSWORD_TOO_SHORT":
      return TOO_SHORT;
    case "PASSWORD_TOO_LONG":
      return TOO_LONG;
  }
  if (error.status === 401) return SESSION_ENDED;
  if (error.status === 429) return TOO_MANY_ATTEMPTS;
  if (error.status === 0) return SERVER_UNREACHABLE;
  return CHANGE_FAILED;
}
