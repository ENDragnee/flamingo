import type { Db, Tx } from "@waldo/db";
import { nightsOf, type LocalDate } from "../domain/dates";
import { freeByNight } from "../domain/rules";
import { capacityByType, occupancyByNight } from "../repositories/availability";
import { listRoomTypes } from "../repositories/bookings";

/**
 * A website room request's availability hint for front desk (EPIC-08/D10),
 * built on the inn's capacity and occupancy counts (EPIC-06/D7): live rooms
 * that are not out of order, less the `booked` and `checked_in` bookings
 * covering each night. Worked out when the queue is read, never stored;
 * confirming runs the booking's own rules (EPIC-08/D11).
 */

/** What a room request asks for: the nights `[from, to)`, the type when one was chosen, the party. */
export interface RoomRequestQuery {
  from: LocalDate;
  to: LocalDate;
  roomTypeId?: string | null | undefined;
  guests: number;
}

/**
 * The verdict, as `@waldo/core/requests`' `RoomAvailabilityVerdict` reads it.
 * `freeCount` is the smallest free count over the nights; `fullNights` are
 * the nights with no room free.
 */
export type RoomRequestVerdict =
  | { verdict: "free"; freeCount: number }
  | { verdict: "not_available"; freeCount: number; fullNights: LocalDate[] };

/** One type's free count on each night. */
interface TypeNights {
  name: string;
  freeCount: number;
  fullNights: LocalDate[];
}

function verdictOf(best: TypeNights | undefined, nights: readonly LocalDate[]): RoomRequestVerdict {
  if (!best) return { verdict: "not_available", freeCount: 0, fullNights: [...nights] };
  return best.fullNights.length === 0
    ? { verdict: "free", freeCount: best.freeCount }
    : { verdict: "not_available", freeCount: best.freeCount, fullNights: best.fullNights };
}

/**
 * The hint for a room request (D10):
 * - with a type, `free` when the type has a room free on every night, else
 *   `not_available` with the full nights; the party is not checked, as the
 *   form already held it to the type's guests (D4);
 * - with no type, `free` when one type that takes the party has a room free
 *   on every night, else `not_available`. The best type decides: the one
 *   with the most rooms free on its fullest night, then the fewest full
 *   nights, then by name.
 *
 * A type that no longer exists, or no type that takes the party, is
 * `not_available` on every night with no room free.
 */
export async function requestRoomAvailability(
  db: Db | Tx,
  query: RoomRequestQuery,
): Promise<RoomRequestVerdict> {
  const nights = nightsOf(query.from, query.to);
  const typed = query.roomTypeId ?? undefined;
  const types = (await listRoomTypes(db, typed)).filter(
    (type) => typed !== undefined || type.maxGuests >= query.guests,
  );
  if (types.length === 0) return verdictOf(undefined, nights);

  const ids = types.map((type) => type.id);
  const capacity = await capacityByType(db, ids);
  const occupancy = await occupancyByNight(db, {
    roomTypeIds: ids,
    from: query.from,
    to: query.to,
  });
  const counted: TypeNights[] = types.map((type) => {
    const free = freeByNight(
      capacity.get(type.id) ?? 0,
      occupancy.get(type.id) ?? new Map(),
      nights,
    );
    return {
      name: type.name,
      freeCount: free.length === 0 ? 0 : Math.min(...free.map((night) => night.free)),
      fullNights: free.filter((night) => night.free === 0).map((night) => night.date),
    };
  });
  const best = counted.sort(
    (a, b) =>
      b.freeCount - a.freeCount ||
      a.fullNights.length - b.fullNights.length ||
      a.name.localeCompare(b.name),
  )[0];
  return verdictOf(best, nights);
}
