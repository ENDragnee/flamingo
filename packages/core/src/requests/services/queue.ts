import {
  REQUEST_PAGE_SIZE,
  type RequestAvailability,
  type RequestDetailView,
  type RequestList,
  type RequestListQuery,
  type RequestView,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { dateOf, requestRoomAvailability } from "../../inn";
import { requestTableAvailability } from "../../lounge";
import { availabilityOf, DATE_PASSED } from "../domain/availability";
import { decodeRequestCursor, encodeRequestCursor, type RequestCursorKey } from "../domain/cursor";
import { reservationPrefill, roomPrefill } from "../domain/prefill";
import { datePassed } from "../domain/request";
import { toRequestView } from "../domain/view";
import { openCounts, queuePage } from "../repositories/queue";
import {
  requestViewRow,
  type RequestSettingsRow,
  type RequestViewRow,
} from "../repositories/shared";
import { BAD_CURSOR, REQUEST_NOT_FOUND, settingsOf, VIEW_REQUESTS } from "./shared";

/**
 * The request queue and one request (FEATURE-0803; EPIC-08/D9, D10), for
 * front desk (`requests.request.view`). Read only: the availability hint is
 * worked out on each read and never stored.
 */

/**
 * The availability hint of an open request (D10): "Date passed" wins, with
 * no count and no query; else the inn's or the lounge's verdict. `null` for
 * a decided request, which shows who decided instead.
 */
async function availabilityFor(
  db: Db | Tx,
  row: RequestViewRow,
  now: Date,
  settings: RequestSettingsRow,
): Promise<RequestAvailability | null> {
  if (row.status !== "open") return null;
  const passed = datePassed(row, now, settings.timezone);
  if (passed) return DATE_PASSED;
  if (row.kind === "room") {
    if (!row.checkInDate || !row.checkOutDate) return null;
    const verdict = await requestRoomAvailability(db, {
      from: dateOf(row.checkInDate),
      to: dateOf(row.checkOutDate),
      roomTypeId: row.roomTypeId,
      guests: row.partySize,
    });
    return availabilityOf(passed, verdict);
  }
  if (!row.startsAt) return null;
  const verdict = await requestTableAvailability(db, {
    startsAt: row.startsAt,
    sectionId: row.sectionId,
    partySize: row.partySize,
    minutes: settings.reservationDefaultMinutes,
  });
  return availabilityOf(passed, verdict);
}

/** The request's view at `now`, with the hint of D10 for an open one. */
async function viewOf(
  db: Db | Tx,
  row: RequestViewRow,
  now: Date,
  settings: RequestSettingsRow,
): Promise<RequestView> {
  const availability = await availabilityFor(db, row, now, settings);
  return toRequestView(row, { now, timeZone: settings.timezone, availability });
}

/** The sort key of `row` in `view`: `createdAt` for `open`, `decidedAt` for the others. */
function keyOf(view: RequestListQuery["view"], row: RequestViewRow): RequestCursorKey {
  const at = view === "open" ? row.createdAt : row.decidedAt;
  if (!at) throw new Error(`Decided request ${row.id} has no decidedAt`);
  return { at, id: row.id };
}

/**
 * `GET /requests` (D9): `open` oldest first; `confirmed` and `declined`
 * newest decision first, with who decided and when. 50 a page, with no
 * other size; `nextCursor` is this view's or `null`, and one this view did
 * not give is `validation` on `cursor`. `kind` keeps one kind's; `counts`
 * are every open request's by kind, whatever the view and the kind.
 */
export async function listRequests(
  ctx: Ctx,
  query: RequestListQuery,
): Promise<Result<RequestList, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REQUESTS);
  let after: RequestCursorKey | undefined;
  if (query.cursor !== undefined) {
    const key = decodeRequestCursor(query.view, query.cursor);
    if (!key) return err(BAD_CURSOR);
    after = key;
  }

  const now = ctx.clock.now();
  const settings = await settingsOf(ctx.db);
  const rows = await queuePage(ctx.db, {
    view: query.view,
    kind: query.kind,
    after,
    take: REQUEST_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, REQUEST_PAGE_SIZE);
  const requests: RequestView[] = [];
  for (const row of page) requests.push(await viewOf(ctx.db, row, now, settings));
  const last = page.at(-1);

  return ok({
    requests,
    nextCursor:
      rows.length > REQUEST_PAGE_SIZE && last
        ? encodeRequestCursor(query.view, keyOf(query.view, last))
        : null,
    counts: await openCounts(ctx.db),
  });
}

/** What the booking or reservation form starts from, for an open request (D9). */
function prefillOf(
  row: RequestViewRow,
  settings: RequestSettingsRow,
): RequestDetailView["prefill"] {
  if (row.status !== "open") return null;
  const facts = {
    guestName: row.guestName,
    phone: row.phone,
    partySize: row.partySize,
    note: row.note,
  };
  if (row.kind === "room") {
    if (!row.checkInDate || !row.checkOutDate) return null;
    return {
      kind: "room",
      booking: roomPrefill({
        ...facts,
        checkInDate: row.checkInDate,
        checkOutDate: row.checkOutDate,
        roomTypeId: row.roomTypeId,
      }),
    };
  }
  if (!row.startsAt) return null;
  return {
    kind: "lounge",
    reservation: reservationPrefill(
      { ...facts, startsAt: row.startsAt, sectionId: row.sectionId },
      settings.timezone,
      settings.reservationDefaultMinutes,
    ),
  };
}

/**
 * `GET /requests/{id}` (D9): the request's view, and for an open one what
 * its booking or reservation form starts from. An unknown id is
 * `not_found`, "No such request".
 */
export async function getRequest(
  ctx: Ctx,
  id: string,
): Promise<Result<RequestDetailView, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REQUESTS);
  if (!isUuid(id)) return err(REQUEST_NOT_FOUND);
  const row = await requestViewRow(ctx.db, id);
  if (!row) return err(REQUEST_NOT_FOUND);
  const settings = await settingsOf(ctx.db);
  const view = await viewOf(ctx.db, row, ctx.clock.now(), settings);
  return ok({ ...view, prefill: prefillOf(row, settings) });
}
