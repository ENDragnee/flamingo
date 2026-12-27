import { conditionalUpdate, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/**
 * The writes that end a reservation (FEATURE-0504; EPIC-05/D9, D10). Each
 * sets `endedAt` in the same update as the status, as
 * `reservation_ended_at` requires (D15).
 */

/**
 * `booked → cancelled` or `booked → no_show`, only while it is still booked,
 * so of two staff ending it at once the second gets `record_changed`.
 */
export function endBookedReservation(
  tx: Tx,
  id: string,
  status: "cancelled" | "no_show",
  endedAt: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.reservation, {
    where: { id, status: "booked" },
    data: { status, endedAt, version: { increment: 1 } },
    select: { id: true },
  });
}

/**
 * `seated → completed` for the reservation seated on this bill, if there is
 * one (D9). Answers the completed reservation's id, or `null` when the bill
 * has none or it was not seated. `Reservation.billId` is unique.
 */
export async function completeReservationOfBill(
  tx: Tx,
  billId: string,
  endedAt: Date,
): Promise<string | null> {
  const [row] = await tx.reservation.updateManyAndReturn({
    where: { billId, status: "seated" },
    data: { status: "completed", endedAt, version: { increment: 1 } },
    select: { id: true },
  });
  return row?.id ?? null;
}
