import { EXCEPTION_KINDS, type ExceptionKind } from "@waldo/contracts";

/**
 * Keyset cursors (EPIC-07/D12). A cursor is base64url of the last row's
 * sort key, tagged with its list, so one list's cursor is refused by the
 * other. It carries no filters: the screen sends the same filters with it.
 *
 * - exceptions: `at` descending, then kind (in `EXCEPTION_KINDS` order),
 *   then id descending;
 * - audit: `at` descending, then id descending.
 */

/** The last exception of a page. */
export interface ExceptionsKey {
  at: Date;
  kind: ExceptionKind;
  id: string;
}

/** The last audit entry of a page; the id is the `BigInt` in digits. */
export interface AuditKey {
  at: Date;
  id: string;
}

interface Keys {
  exceptions: ExceptionsKey;
  audit: AuditKey;
}
export type CursorList = keyof Keys;

const encode = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

/** The `nextCursor` after `key` in `list`. */
export function encodeCursor<L extends CursorList>(list: L, key: Keys[L]): string {
  if (list === "exceptions") {
    const { at, kind, id } = key as ExceptionsKey;
    return encode({ l: "exceptions", at: at.toISOString(), kind, id });
  }
  const { at, id } = key as AuditKey;
  return encode({ l: "audit", at: at.toISOString(), id });
}

const isInstant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T/.test(value) &&
  !Number.isNaN(Date.parse(value));

/**
 * The key a cursor names, or `null` when it is not one `list` gave: not
 * base64url JSON, another list's, or a key of the wrong shape (D12; the use
 * case answers `validation` on `cursor`).
 */
export function decodeCursor<L extends CursorList>(list: L, cursor: string): Keys[L] | null {
  let value: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.l !== list || !isInstant(record.at) || typeof record.id !== "string") return null;
  if (record.id.length === 0 || record.id.length > 64) return null;
  const at = new Date(record.at);
  if (list === "exceptions") {
    const kind = record.kind;
    if (!(EXCEPTION_KINDS as readonly unknown[]).includes(kind)) return null;
    return { at, kind: kind as ExceptionKind, id: record.id } as Keys[L];
  }
  if (!/^\d{1,19}$/.test(record.id)) return null;
  return { at, id: record.id } as Keys[L];
}
