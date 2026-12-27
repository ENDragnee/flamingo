import { z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema } from "@waldo/contracts";
import type { Result } from "@waldo/shared";
import type { UseCaseError } from "./deps";
import { ApiProblem } from "./errors";

/**
 * Helpers every module's routes share. A module imports these and the
 * platform's middleware, never another module (EPIC-11/D4).
 */

/** A `{ data }` JSON body of `schema`. */
export const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
/** A refusal's response: the `{ error }` body. */
export const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
/** A required JSON request body of `schema`. */
export const body = <T extends z.ZodType>(schema: T) => ({
  body: { required: true, content: { "application/json": { schema } } },
});
export const idParam = z.object({ id: z.string().min(1) });

/** The value, or the use case's error as the `{ error }` response. */
export function unwrapped<T>(result: Result<T, UseCaseError>): T {
  if (result.ok) return result.value;
  const { code, message, fields, details } = result.error;
  const all = { ...details, ...(fields && { fields }) };
  throw new ApiProblem(code, message, Object.keys(all).length > 0 ? all : undefined);
}
