import { z } from "@hono/zod-openapi";
import { dataEnvelope, errorBodySchema, type CsvExport } from "@waldo/contracts";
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

/** A `text/csv` response's OpenAPI description (EPIC-07/D14). */
export const csv = (description: string) => ({
  description,
  headers: z.object({
    "content-disposition": z.string().meta({
      description: 'attachment; filename="flamingo-<report>-<from>-to-<to>.csv"',
    }),
  }),
  content: { "text/csv": { schema: z.string() } },
});

/**
 * A use case's CSV export as the download (EPIC-07/D14): `text/csv;
 * charset=utf-8` with a byte-order mark, so a spreadsheet opens it as
 * UTF-8, and `Content-Disposition: attachment` with its file name. Not
 * cached: every export is audited.
 */
export function csvResponse(file: CsvExport): Response {
  const filename = file.filename.replace(/[^A-Za-z0-9._-]/g, "_");
  return new Response(`\uFEFF${file.content}`, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
