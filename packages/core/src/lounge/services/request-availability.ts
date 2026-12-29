import type { Db, Tx } from "@waldo/db";
import { loungeSettings } from "../repositories/settings";
import {
  freeTablesBySection,
  sectionBookingsBySection,
} from "../repositories/request-availability";

/**
 * A website lounge request's availability hint for front desk
 * (EPIC-08/D10). Worked out when the queue is read, never stored;
 * confirming runs the reservation's own rules (EPIC-08/D11).
 */

/** What a lounge request asks for: its start, the area when one was chosen, the party. */
export interface TableRequestQuery {
  startsAt: Date;
  sectionId?: string | null | undefined;
  partySize: number;
  /**
   * The window's length; `VenueSettings.reservationDefaultMinutes` when
   * left out. The queue passes the one it read for the whole page.
   */
  minutes?: number | undefined;
}

/** The verdict, as `@waldo/core/requests`' `TableAvailabilityVerdict` reads it. */
export interface TableRequestVerdict {
  verdict: "free" | "not_available";
  /** The tables left. */
  freeCount: number;
}

/**
 * The hint for a lounge request (D10), over `[startsAt, startsAt + minutes)`:
 * the live tables of the section (or of every section) that seat the party
 * and have no `booked` or `seated` reservation meeting the window
 * (EPIC-05/D5), less, in each section, the section bookings meeting it
 * (EPIC-05/D6), never below none. `free` when at least one is left.
 */
export async function requestTableAvailability(
  db: Db | Tx,
  query: TableRequestQuery,
): Promise<TableRequestVerdict> {
  const minutes = query.minutes ?? (await loungeSettings(db)).reservationDefaultMinutes;
  const window = {
    startsAt: query.startsAt,
    endsAt: new Date(query.startsAt.getTime() + minutes * 60_000),
  };
  const sectionId = query.sectionId ?? undefined;
  const free = await freeTablesBySection(db, window, { sectionId, partySize: query.partySize });
  const taken = await sectionBookingsBySection(db, window, sectionId);
  let freeCount = 0;
  for (const [section, tables] of free)
    freeCount += Math.max(0, tables - (taken.get(section) ?? 0));
  return { verdict: freeCount > 0 ? "free" : "not_available", freeCount };
}
