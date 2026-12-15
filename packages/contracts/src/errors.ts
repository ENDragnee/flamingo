import { z } from "zod";

/**
 * The closed set of error codes the API returns. Codes are semantic, not a
 * restatement of the HTTP status: clients branch on `code`; `message` is for
 * people and may be reworded at any time. Adding a code is additive; changing
 * or removing one breaks clients.
 */
export const ERROR_CODES = [
  "validation",
  "unauthenticated",
  "forbidden",
  "not_found",
  "record_changed",
  "conflict",
  "charge_pending",
  "rate_limited",
  "unavailable",
  "internal",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** The HTTP status each code is sent with. */
export const ERROR_STATUS = {
  validation: 422,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  record_changed: 409,
  conflict: 409,
  charge_pending: 409,
  rate_limited: 429,
  unavailable: 503,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

/** Message shown when a conditional write loses a race (design D7). */
export const RECORD_CHANGED_MESSAGE = "This record was already handled";

/**
 * One field's validation failures. `field` is a dotted path into the body
 * (`items.0.quantity`). The rejected value is never echoed back: it may be a
 * password typed into the wrong box.
 */
export const fieldErrorSchema = z.object({
  field: z.string(),
  messages: z.array(z.string()),
});

export const errorBodySchema = z
  .object({
    error: z.object({
      code: z.enum(ERROR_CODES),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  })
  .meta({ id: "ErrorBody" });

export type ErrorBody = z.infer<typeof errorBodySchema>;
export type FieldError = z.infer<typeof fieldErrorSchema>;
