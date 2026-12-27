import type { ReservationListView } from "@waldo/contracts";
import type { Db, Prisma } from "@waldo/db";
import type { BoardBooking, LocalDay } from "../domain/lists";
import { RESERVATION_SELECT, type ReservationRow } from "./reservations";

/**
 * The Reservations list's and the table board's queries (EPIC-05/D11), on
 * `(startsAt)`, `(tableId, startsAt)`, `(sectionId, startsAt)` and the
 * partial index `reservation_live_by_start` (D15). The views' `where`
 * clauses say what `listViewOf` says.
 */

/** Where each view's reservations are (D11), as of `now` on the local `day`. */
function viewWhere(
  view: ReservationListView,
  day: LocalDay,
  now: Date,
): Prisma.ReservationWhereInput {
  const onDay = { startsAt: { gte: day.start, lt: day.end } };
  switch (view) {
    case "today":
      return {
        OR: [
          onDay,
          { status: "seated" },
          { status: "booked", startsAt: { lt: day.start }, endsAt: { gt: now } },
        ],
      };
    case "upcoming":
      return { startsAt: { gte: day.end }, status: { not: "seated" } };
    case "past":
      return {
        startsAt: { lt: day.start },
        status: { not: "seated" },
        NOT: { status: "booked", endsAt: { gt: now } },
      };
  }
}

/** A section booking of this section, or a booking on one of its tables. */
function inSection(sectionId: string | undefined): Prisma.ReservationWhereInput {
  return sectionId === undefined ? {} : { OR: [{ sectionId }, { table: { sectionId } }] };
}

/** One view's reservations: Today and Coming up in time order, Past newest first. */
export function listReservations(
  db: Db,
  view: ReservationListView,
  { day, now, sectionId }: { day: LocalDay; now: Date; sectionId: string | undefined },
): Promise<ReservationRow[]> {
  const direction = view === "past" ? "desc" : "asc";
  return db.reservation.findMany({
    where: { AND: [viewWhere(view, day, now), inSection(sectionId)] },
    orderBy: [{ startsAt: direction }, { id: direction }],
    select: RESERVATION_SELECT,
  });
}

/** How many reservations each view holds, for the screen's chips. */
export async function countReservations(
  db: Db,
  { day, now, sectionId }: { day: LocalDay; now: Date; sectionId: string | undefined },
): Promise<Record<ReservationListView, number>> {
  const count = (view: ReservationListView) =>
    db.reservation.count({ where: { AND: [viewWhere(view, day, now), inSection(sectionId)] } });
  const [today, upcoming, past] = await Promise.all([
    count("today"),
    count("upcoming"),
    count("past"),
  ]);
  return { today, upcoming, past };
}

/**
 * Booked reservations whose window has not ended and that start before
 * `horizon`, on a live table of a live section or for a live section (D11).
 */
export function boardBookings(db: Db, now: Date, horizon: Date): Promise<BoardBooking[]> {
  return db.reservation.findMany({
    where: {
      status: "booked",
      startsAt: { lt: horizon },
      endsAt: { gt: now },
      OR: [
        { tableId: { not: null }, table: { removedAt: null, section: { removedAt: null } } },
        { tableId: null, section: { removedAt: null } },
      ],
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      guestName: true,
      partySize: true,
      startsAt: true,
      endsAt: true,
      status: true,
      sectionId: true,
      tableId: true,
    },
  });
}
