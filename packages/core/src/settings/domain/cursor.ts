/**
 * The closed days' keyset cursor (EPIC-04/D7, amendment): base64url of the
 * last row's day number, tagged with the list so another list's is refused.
 * Only one day is open at a time, so numbers run in the order days closed.
 */
const LIST = "closed-days";

/** The `nextCursor` after the day numbered `number`. */
export function encodeClosedDayCursor(number: number): string {
  return Buffer.from(JSON.stringify({ k: LIST, n: number }), "utf8").toString("base64url");
}

/** The day number a cursor names, or `null` when this list did not give it. */
export function decodeClosedDayCursor(cursor: string): number | null {
  let value: unknown;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { k, n } = value as Record<string, unknown>;
  // `BusinessDay.number` is a 32-bit integer.
  return k === LIST && Number.isInteger(n) && Math.abs(n as number) < 2 ** 31
    ? (n as number)
    : null;
}
