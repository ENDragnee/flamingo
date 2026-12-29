import type { Db, Tx } from "@waldo/db";
import type { ReservationWindow } from "../domain/reservation";

/**
 * The counts a lounge request's availability hint is decided on
 * (FEATURE-0803, EPIC-08/D10): the tables free for the window (EPIC-05/D5)
 * and the section bookings that will take one (EPIC-05/D6).
 */

/** Live reservations, which hold a window (EPIC-05/D5). */
const LIVE = { in: ["booked", "seated"] as ("booked" | "seated")[] };

/**
 * Per live section, the live tables that seat `partySize` and have no
 * `booked` or `seated` reservation meeting `window`. `sectionId` keeps one
 * section's; a section with no such table is left out.
 */
export async function freeTablesBySection(
  db: Db | Tx,
  window: ReservationWindow,
  query: { sectionId?: string | undefined; partySize: number },
): Promise<Map<string, number>> {
  const rows = await db.diningTable.groupBy({
    by: ["sectionId"],
    where: {
      removedAt: null,
      section: { removedAt: null },
      ...(query.sectionId !== undefined && { sectionId: query.sectionId }),
      seats: { gte: query.partySize },
      reservations: {
        none: { status: LIVE, startsAt: { lt: window.endsAt }, endsAt: { gt: window.startsAt } },
      },
    },
    _count: { _all: true },
  });
  return new Map(rows.map((row) => [row.sectionId, row._count._all]));
}

/**
 * Per section, the live section bookings (no table yet) meeting `window`:
 * each will take a table of its section when seated (EPIC-05/D6, D8).
 * `sectionId` keeps one section's.
 */
export async function sectionBookingsBySection(
  db: Db | Tx,
  window: ReservationWindow,
  sectionId?: string,
): Promise<Map<string, number>> {
  const rows = await db.reservation.groupBy({
    by: ["sectionId"],
    where: {
      status: LIVE,
      tableId: null,
      sectionId: sectionId ?? { not: null },
      startsAt: { lt: window.endsAt },
      endsAt: { gt: window.startsAt },
    },
    _count: { _all: true },
  });
  return new Map(
    rows.flatMap((row) => (row.sectionId === null ? [] : [[row.sectionId, row._count._all]])),
  );
}
