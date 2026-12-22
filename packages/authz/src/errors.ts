import type { Decision } from "./model";

/**
 * No valid session or credentials. `code` and `status` match the API's
 * `unauthenticated` error, so a handler can pass them straight through.
 */
export class AuthenticationError extends Error {
  readonly code = "unauthenticated";
  readonly status = 401;

  constructor(message = "Sign in to continue") {
    super(message);
    this.name = "AuthenticationError";
  }
}

/**
 * Signed in, but not allowed. Carries the decision for logs and tests. The
 * message shown to people is generic, so it never reveals the policy, unless
 * the rule that refused says what to tell them (`Rule.refusal`).
 */
export class AuthorizationError extends Error {
  readonly code = "forbidden";
  readonly status = 403;

  constructor(
    readonly decision: Decision,
    message = decision.refusal?.message ?? "You do not have permission to do this",
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export function isAuthenticationError(error: unknown): error is AuthenticationError {
  return error instanceof AuthenticationError;
}

export function isAuthorizationError(error: unknown): error is AuthorizationError {
  return error instanceof AuthorizationError;
}
