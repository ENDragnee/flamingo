import { ApiError } from "@waldo/api-client";

/** What a screen shows for a call the server refused: one message, and one per field it names. */
export interface Refusal {
  message: string;
  fields: Readonly<Record<string, string>>;
}

/** The words for the refusals that depend on what the screen edits. */
export interface RefusalWords {
  /** A lost race (`record_changed`, DEC-0020). */
  changedElsewhere: string;
  /** The record is gone (`not_found`). */
  notFound: string;
}

export const SERVER_UNREACHABLE = "Can't reach the server. Check the connection, then try again.";
export const SIGNED_OUT = "Your session has ended. Sign in again.";
export const ACTION_FAILED = "Couldn't save. Try again.";

/** The record was already handled by someone else, or is gone. */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === "record_changed" || error.code === "not_found");

/** No answer came, so the write may or may not have been made. */
export const isUnanswered = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status === 0 || error.status >= 500;

/** Which rule refused the write, for a screen that does more than show the message. */
export function refusalReason(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const { details } = error;
  if (typeof details !== "object" || details === null || !("reason" in details)) return undefined;
  return typeof details.reason === "string" ? details.reason : undefined;
}

/**
 * The refusal for an admin write that failed. Rules and conflicts carry their
 * own words from the server, so those are shown as sent; field errors
 * (`details.fields`) go beside their field.
 */
export function refusalOf(error: unknown, words: RefusalWords): Refusal {
  if (!(error instanceof ApiError)) return { message: ACTION_FAILED, fields: {} };
  if (error.status === 0) return { message: SERVER_UNREACHABLE, fields: {} };
  switch (error.code) {
    case "record_changed":
      return { message: words.changedElsewhere, fields: {} };
    case "not_found":
      return { message: words.notFound, fields: {} };
    case "unauthenticated":
      return { message: SIGNED_OUT, fields: {} };
    default:
      return { message: error.message || ACTION_FAILED, fields: fieldsOf(error.details) };
  }
}

/**
 * The refusal for a new order that failed. The API refuses a list that isn't
 * the whole group (`validation`), which here means someone added or removed
 * one meanwhile, since the screen always sends every one it has.
 */
export function orderRefusalOf(error: unknown, words: RefusalWords): Refusal {
  return error instanceof ApiError && error.code === "validation"
    ? { message: words.changedElsewhere, fields: {} }
    : refusalOf(error, words);
}

/** `details.fields` of an error body (`[{ field, messages }]`), first message per field. */
function fieldsOf(details: unknown): Record<string, string> {
  if (typeof details !== "object" || details === null || !("fields" in details)) return {};
  const { fields } = details;
  if (!Array.isArray(fields)) return {};
  const byField: Record<string, string> = {};
  for (const entry of fields as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { field, messages } = entry as { field?: unknown; messages?: unknown };
    const first = Array.isArray(messages) ? messages[0] : undefined;
    if (typeof field === "string" && typeof first === "string" && !(field in byField)) {
      byField[field] = first;
    }
  }
  return byField;
}
