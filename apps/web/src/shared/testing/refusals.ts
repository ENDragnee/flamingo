import { HttpResponse } from "msw";

/** Messages by field. */
export type Fields = Record<string, string>;

/** An error body as the API sends it (`errorBodySchema` in `@waldo/contracts`). */
export const refuse = (status: number, code: string, message: string, details?: object) =>
  HttpResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });

export const refuseFields = (status: number, code: string, message: string, fields: Fields) =>
  refuse(status, code, message, {
    fields: Object.entries(fields).map(([field, text]) => ({ field, messages: [text] })),
  });

/** A write that lost a race (DEC-0020). */
export const changed = () => refuse(409, "record_changed", "This record was already handled");

/** Names are compared without regard to case, as `citext` does. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
