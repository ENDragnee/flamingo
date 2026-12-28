import type { RequestListView } from "@waldo/contracts";
import { isUuid } from "@waldo/shared";

/**
 * The queue's keyset cursor (EPIC-08/D9): base64url of the view and the
 * last row's sort key, so one view's cursor is refused by another. It
 * carries no filter: the screen sends the same `view` and `kind` with it.
 *
 * - `open`: `createdAt` ascending, then id ascending (spec "Oldest first");
 * - `confirmed`, `declined`: `decidedAt` descending, then id descending.
 */

/** The last row of a page: `at` is `createdAt` for `open`, `decidedAt` for the others. */
export interface RequestCursorKey {
  at: Date;
  id: string;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

/** The `nextCursor` after `key` in `view`. */
export function encodeRequestCursor(view: RequestListView, key: RequestCursorKey): string {
  return encode({ v: view, at: key.at.toISOString(), id: key.id });
}

const isInstant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(value) &&
  !Number.isNaN(Date.parse(value));

/**
 * The key a cursor names, or `null` when `view` did not give it: not
 * base64url JSON, another view's, or a key of the wrong shape (the use case
 * answers `validation` on `cursor`, "This link to a page is no longer valid").
 */
export function decodeRequestCursor(
  view: RequestListView,
  cursor: string,
): RequestCursorKey | null {
  let value: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== view || !isInstant(record.at)) return null;
  if (typeof record.id !== "string" || !isUuid(record.id)) return null;
  return { at: new Date(record.at), id: record.id };
}
