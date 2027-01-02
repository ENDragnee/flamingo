import { isUuid } from "@waldo/shared";

/**
 * The paid bills' keyset cursor (EPIC-04/D1, amendment): base64url of the
 * last row's `closedAt` and id, tagged with the list so another list's is
 * refused. It carries no search: the screen sends the same `q` with it.
 */
export interface PaidBillKey {
  at: Date;
  id: string;
}

const LIST = "paid-bills";

/** The `nextCursor` after `key`. */
export function encodePaidBillCursor(key: PaidBillKey): string {
  const value = { k: LIST, at: key.at.toISOString(), id: key.id };
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** The key a cursor names, or `null` when this list did not give it. */
export function decodePaidBillCursor(cursor: string): PaidBillKey | null {
  let value: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { k, at, id } = value as Record<string, unknown>;
  if (k !== LIST || typeof at !== "string" || typeof id !== "string") return null;
  if (!/^\d{4}-\d{2}-\d{2}T/.test(at) || Number.isNaN(Date.parse(at)) || !isUuid(id)) return null;
  return { at: new Date(at), id };
}
