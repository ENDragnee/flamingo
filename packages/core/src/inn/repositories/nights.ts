import type { Tx } from "@waldo/db";
import { dateOf, dbDate, type LocalDate } from "../domain/dates";
import { nightDescription } from "../domain/lines";
import { dueNights } from "../domain/rules";

/**
 * Posts every due night of a stay not yet on its folio (EPIC-06/D12), at the
 * booking's room type's rate now, and answers how many it added. Used by
 * check-in (with `firstNight`), check-out and the `night-audit` job. The
 * unique `(folioId, nightDate)` and `ON CONFLICT DO NOTHING` post a night
 * once however many paths reach it. `postedById` is null only for the job's
 * nights (`folio_line_poster`); `businessDayId` is the open day, if any.
 */
export async function postDueNights(
  tx: Tx,
  stay: { bookingId: string; folioId: string },
  options: {
    currentNight: LocalDate;
    postedById: string | null;
    businessDayId: string | null;
    firstNight?: boolean;
  },
): Promise<number> {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: stay.bookingId },
    select: {
      checkInDate: true,
      checkOutDate: true,
      roomType: { select: { name: true, nightlyRate: true } },
    },
  });
  const posted = await tx.folioLine.findMany({
    where: { folioId: stay.folioId, kind: "night" },
    select: { nightDate: true },
  });
  const nights = dueNights(
    { checkInDate: dateOf(booking.checkInDate), checkOutDate: dateOf(booking.checkOutDate) },
    posted.flatMap(({ nightDate }) => (nightDate ? [dateOf(nightDate)] : [])),
    options.currentNight,
    { firstNight: options.firstNight ?? false },
  );
  if (nights.length === 0) return 0;
  const { count } = await tx.folioLine.createMany({
    data: nights.map((night) => ({
      folioId: stay.folioId,
      kind: "night" as const,
      nightDate: dbDate(night),
      description: nightDescription(night, booking.roomType.name),
      amount: booking.roomType.nightlyRate,
      postedById: options.postedById,
      businessDayId: options.businessDayId,
    })),
    skipDuplicates: true,
  });
  return count;
}
