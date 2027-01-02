import type { BookingSection, ServingWaiter } from "@waldo/contracts";
import type { Ctx } from "../../context";
import { activeWaiters } from "../../staff";
import { sectionsWithTables } from "../../venue";
import { BOOK, SEAT } from "./shared";

/**
 * What the booking form and the seat dialog choose from, for staff who may
 * not read the table board or the staff list (EPIC-05/D3, D8). `venue` and
 * `staff` own the rows; each permission is checked here.
 */

/**
 * `GET /reservations/places`: the live sections in floor order, each with
 * its live tables, for `lounge.reservation.book`.
 */
export async function bookingPlaces(ctx: Ctx): Promise<BookingSection[]> {
  ctx.access.assert(ctx.actor, BOOK);
  return sectionsWithTables(ctx.db);
}

/**
 * `GET /reservations/waiters`: who may own a seated table's bill, for
 * `lounge.reservation.seat`: the active waiters `seatReservation` accepts as
 * `ownerId`, by name.
 */
export async function servingWaiters(ctx: Ctx): Promise<ServingWaiter[]> {
  ctx.access.assert(ctx.actor, SEAT);
  return activeWaiters(ctx.db);
}
