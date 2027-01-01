import { ApiError, type Reservation, type SeatableTable } from "@waldo/api-client";
import { refusalOf, refusalReason } from "@/shared/api-refusal";
import { seatingOpen, type Seater, type SeatingBooking } from "@/shared/seat-reservation";

/** Whether "Seat" can work now: booked, and within its time. The API decides. */
export const canSeat = (
  { status, ...times }: Pick<Reservation, "status" | "startsAt" | "endsAt">,
  now: number,
): boolean => status === "booked" && seatingOpen(times, now);

/** Whether someone has to say who serves the table before it is seated. */
export const needsWaiter = ({ waiter }: Pick<SeatableTable, "waiter">, { unassigned }: Seater) =>
  waiter === null && unassigned !== "theirs";

/** The booked table, when it is free and there is nothing to ask first (EPIC-05/D16). */
export const straightTo = (
  tables: readonly SeatableTable[],
  seater: Seater,
): SeatableTable | undefined => tables.find((table) => table.booked && !needsWaiter(table, seater));

/** What to do in the list of free tables, or that there is none. */
export function pickText(
  { table, section }: SeatingBooking,
  tables: readonly SeatableTable[],
): string {
  // The booked table is missing from the list while it is in use or booked for someone else.
  const taken = table && !tables.some(({ booked }) => booked) ? `${table.label} is not free. ` : "";
  const within = table ? "" : ` in ${section.name}`;
  return tables.length > 0
    ? `${taken}Choose a free table${within}.`
    : `${taken}No ${taken ? "other " : ""}table${within} is free now. Tables show here as they become free.`;
}

/** "Seats 4", or "Seats 4, too small for 6". */
export const seatsText = ({ seats, overCapacity }: SeatableTable, partySize: number): string =>
  overCapacity ? `Seats ${seats}, too small for ${partySize}` : `Seats ${seats}`;

/** Who will have the bill, as the list of tables says it. */
export const waiterText = ({ waiter }: SeatableTable, { unassigned }: Seater): string =>
  waiter?.name ?? (unassigned === "theirs" ? "No waiter, so the bill is yours" : "No waiter");

/** What stands in the way of seating, and what can be done about it. */
export interface SeatingProblem {
  /**
   * `confirm`: it can be sent again, confirmed. `over`: this booking can't be
   * seated now, at any table. `retry`: another table or another try may work.
   */
  kind: "confirm" | "over" | "retry";
  message: string;
  /** About the waiter who was chosen. */
  waiter?: string | undefined;
}

/** A refused seating, or a list of tables that could not be read, in the API's words where they help. */
export function seatingProblem(error: unknown, guestName: string): SeatingProblem {
  const { message, fields } = refusalOf(error, {
    changedElsewhere: "Someone else has just changed this reservation.",
    notFound: "This reservation is no longer there.",
  });
  switch (refusalReason(error)) {
    case "over_capacity":
      return { kind: "confirm", message };
    case "not_booked":
      return {
        kind: "over",
        message: `${guestName} is already seated, or the booking was closed. The Reservations list says which.`,
      };
    case "not_seatable_now":
      return { kind: "over", message };
  }
  if (error instanceof ApiError && error.code === "not_found") return { kind: "over", message };
  return { kind: "retry", message: fields["tableId"] ?? message, waiter: fields["ownerId"] };
}
