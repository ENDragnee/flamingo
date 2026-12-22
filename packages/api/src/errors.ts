import {
  ERROR_STATUS,
  errorBodySchema,
  type ErrorBody,
  type ErrorCode,
  type FieldError,
} from "@waldo/contracts";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Hook } from "@hono/zod-openapi";
import type { ZodError } from "zod";

/** Thrown by handlers for an expected failure; the error handler turns it into `{ error }`. */
export class ApiProblem extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = "ApiProblem";
  }
}

export function problemResponse(c: Context, problem: ApiProblem) {
  const body: ErrorBody = {
    error: {
      code: problem.code,
      message: problem.message,
      ...(problem.details ? { details: problem.details } : {}),
    },
  };
  return c.json(body, ERROR_STATUS[problem.code] as ContentfulStatusCode);
}

/** Maps zod issues to `{ field, messages }`, without echoing the rejected values. */
export function fieldErrors(error: ZodError): FieldError[] {
  const byField = new Map<string, string[]>();
  for (const issue of error.issues) {
    const field = issue.path.join(".") || "(body)";
    byField.set(field, [...(byField.get(field) ?? []), issue.message]);
  }
  return [...byField].map(([field, messages]) => ({ field, messages }));
}

/** The error response every operation can return, for its OpenAPI description. */
export const errorResponses = {
  500: {
    description: "Unexpected server error",
    content: { "application/json": { schema: errorBodySchema } },
  },
} as const;

/**
 * Answers a body, query or param that fails its schema with 422 `{ error }`.
 * Each `OpenAPIHono` with inputs needs it: a sub-app does not inherit its
 * parent's.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- as Hono types a default hook
export const validationHook: Hook<any, any, any, any> = (result, c) => {
  if (!result.success) {
    return problemResponse(
      c,
      new ApiProblem("validation", "Some fields are not valid", {
        fields: fieldErrors(result.error),
      }),
    );
  }
};
