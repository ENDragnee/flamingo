/**
 * The item history's keyset cursor (EPIC-09/D14): base64url of the item and
 * the last row's `at` and `id`, so another item's cursor, or another
 * list's, is refused. It carries no filter: the screen sends the same
 * `kinds` with it. Newest first: `at` descending, then `id` descending.
 */

export interface StockCursorKey {
  at: Date;
  /** The movement's `BigInt` id, as a string of digits. */
  id: string;
}

const KIND = "stock-history";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

/** The `nextCursor` after `key` in `stockItemId`'s history. */
export function encodeStockCursor(stockItemId: string, key: StockCursorKey): string {
  return encode({ k: KIND, item: stockItemId, at: key.at.toISOString(), id: key.id });
}

const isInstant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(value) &&
  !Number.isNaN(Date.parse(value));

/**
 * The key a cursor names, or `null` when this item's history did not give
 * it: not base64url JSON, another item's or another list's, or a key of the
 * wrong shape (the use case answers `validation` on `cursor`).
 */
export function decodeStockCursor(stockItemId: string, cursor: string): StockCursorKey | null {
  let value: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.k !== KIND || record.item !== stockItemId || !isInstant(record.at)) return null;
  if (typeof record.id !== "string" || !/^\d{1,19}$/.test(record.id)) return null;
  return { at: new Date(record.at), id: record.id };
}
