import { z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema } from "@waldo/contracts";
import type { ApiDeps } from "../deps";
import { ApiProblem } from "../errors";

/** Helpers the table service routes share (EPIC-03). */

export const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema: dataEnvelope(schema) },
});
export const problem = (description: string) => ({
  description,
  content: { "application/json": { schema: errorBodySchema } },
});
export const body = <T extends z.ZodType>(schema: T) => ({
  body: { required: true, content: { "application/json": { schema } } },
});
export const idParam = z.object({ id: z.string().min(1) });

/** The use cases, or `unavailable` when the app passed none. */
export function serviceOf(deps: ApiDeps) {
  return () => {
    if (!deps.service) throw new ApiProblem("unavailable", "Table service is not configured");
    return deps.service;
  };
}
