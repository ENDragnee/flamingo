import { dataEnvelope, errorBodySchema, guestCallResultSchema } from "@waldo/contracts";

/** What a guest reads for any code that is not a live table's (EPIC-08/D19). */
export const OUT_OF_DATE = "This QR code is out of date. Please ask a member of staff.";
export const TABLE_UNREAD =
  "We can't check your table right now. Reload the page to try again, or ask a member of staff.";
export const NO_ANSWER =
  "We couldn't send your call. Check your connection, then try again, or ask a member of staff.";
/** Everyone on the venue's Wi-Fi may share one address, so it doesn't blame the guest. */
export const TOO_MANY = "Too many calls just now. Wait a minute, then try again.";
export const NOT_SENT = "We couldn't send your call. Try again, or ask a member of staff.";

/** What became of a press on "Call waiter". */
export type CallAnswer =
  | { step: "coming"; message: string }
  | { step: "failed"; message: string }
  | { step: "outOfDate" };

const resultSchema = dataEnvelope(guestCallResultSchema);

/** Reads the call route's answer (`POST /api/public/tables/{qrCode}/call`). */
export function callAnswer(status: number, body: unknown): CallAnswer {
  if (status === 200) {
    const result = resultSchema.safeParse(body);
    if (result.success) return { step: "coming", message: result.data.data.message };
  }
  // By its code: a 404 from anything but the route says nothing about the QR code.
  const code = errorBodySchema.safeParse(body).data?.error.code;
  if (code === "not_found") return { step: "outOfDate" };
  return { step: "failed", message: status === 429 ? TOO_MANY : NOT_SENT };
}

/** The key of a press that failed, and when it was first sent. */
export interface FailedPress {
  key: string;
  at: number;
}

const SAME_PRESS_MS = 60_000;

/**
 * The key for a press at `now`. Trying a failed press again keeps its key, so
 * a call that did arrive is not made twice (EPIC-03/D9). Only for a minute:
 * the server answers a known key without calling anyone, which would leave a
 * guest who presses again much later waiting for nobody.
 */
export function pressKey(failed: FailedPress | null, now: number, newKey: () => string) {
  return failed && now - failed.at < SAME_PRESS_MS ? failed : { key: newKey(), at: now };
}
