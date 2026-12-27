import type { ReservationList, ReservationListQuery, UpcomingReservations } from "@waldo/contracts";
import type { Ctx } from "../../context";
import { localDay, upcomingBoard, upcomingHorizon } from "../domain/lists";
import { boardBookings, countReservations, listReservations } from "../repositories/lists";
import { loungeSettings } from "../repositories/settings";
import { reservationViewFor, VIEW } from "./shared";

/**
 * The Reservations screen's list (EPIC-05/D11): one view, Today, Coming up
 * or Past, by the venue's local date, with every view's count for the
 * chips, optionally for one section. The late flag is as of `ctx.clock`
 * (D10); the phone only for `lounge.reservation.contact` (D12).
 */
export async function listReservationsView(
  ctx: Ctx,
  query: ReservationListQuery,
): Promise<ReservationList> {
  ctx.access.assert(ctx.actor, VIEW);
  const now = ctx.clock.now();
  const { timezone } = await loungeSettings(ctx.db);
  const scope = { day: localDay(now, timezone), now, sectionId: query.sectionId };

  const [rows, counts] = await Promise.all([
    listReservations(ctx.db, query.view, scope),
    countReservations(ctx.db, scope),
  ]);
  return {
    view: query.view,
    reservations: rows.map((row) => reservationViewFor(ctx, row)),
    counts,
  };
}

/**
 * The table board's reservations (D11): for each live table its next
 * booking within the next 3 hours, late ones included, and for each
 * section the count of its section bookings then and when the first
 * starts. The board reads it beside `service.tableBoard`, which never reads
 * reservations.
 */
export async function upcomingReservations(ctx: Ctx): Promise<UpcomingReservations> {
  ctx.access.assert(ctx.actor, VIEW);
  const now = ctx.clock.now();
  const board = upcomingBoard(await boardBookings(ctx.db, now, upcomingHorizon(now)), now);
  return {
    tables: board.tables.map(({ tableId, reservation }) => ({
      tableId,
      reservation: {
        ...reservation,
        startsAt: reservation.startsAt.toISOString(),
        endsAt: reservation.endsAt.toISOString(),
      },
    })),
    sections: board.sections.map(({ sectionId, count, firstStartsAt }) => ({
      sectionId,
      count,
      firstStartsAt: firstStartsAt.toISOString(),
    })),
  };
}
