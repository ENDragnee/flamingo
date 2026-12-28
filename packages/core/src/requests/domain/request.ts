import type { RequestKind, RequestStatus } from "@waldo/contracts";
import { dateOf, type LocalDate } from "../../inn";
import { localDateOf } from "../../lounge";

/**
 * A website request and its states (EPIC-08/D2, D3). A request holds no
 * room or table (DEC-0006): it is a kind, a guest, a party and the kind's
 * own fields, until front desk confirms or declines it.
 */

export { normalisePhone } from "@waldo/contracts";

/** What a decision does to a request (D2). */
export type RequestAction = "confirm" | "decline";

/**
 * ```text
 * open ──confirm──▶ confirmed
 *   └───decline───▶ declined
 * ```
 * `confirmed` and `declined` are final. There is no `expired`: a request
 * whose date has passed stays open, flagged "Date passed" (D3, D10).
 */
export const REQUEST_TRANSITIONS: Readonly<
  Record<RequestStatus, Partial<Record<RequestAction, RequestStatus>>>
> = {
  open: { confirm: "confirmed", decline: "declined" },
  confirmed: {},
  declined: {},
};

/** The status `action` leads to from `status`, or `null` when it is not allowed. */
export function nextRequestStatus(
  status: RequestStatus,
  action: RequestAction,
): RequestStatus | null {
  return REQUEST_TRANSITIONS[status]?.[action] ?? null;
}

/** The facts "Date passed" reads: a room request's check-in, a lounge one's start. */
export interface DatedRequest {
  kind: RequestKind;
  /** A `@db.Date`: the local date at UTC midnight. */
  checkInDate: Date | null;
  startsAt: Date | null;
}

/**
 * "Date passed" (D3): a room request whose check-in is before today, the
 * local date of `now` in `timeZone`; a lounge request whose start has come.
 * A room request for today has not passed, so front desk may still book
 * tonight.
 */
export function datePassed(request: DatedRequest, now: Date, timeZone: string): boolean {
  if (request.kind === "room") {
    if (!request.checkInDate) return false;
    return dateOf(request.checkInDate) < todayIn(now, timeZone);
  }
  return request.startsAt !== null && request.startsAt.getTime() <= now.getTime();
}

/** Today, the venue's local calendar date of `now` (D3). */
export function todayIn(now: Date, timeZone: string): LocalDate {
  return localDateOf(now, timeZone);
}
