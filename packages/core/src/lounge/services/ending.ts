import type { CancelReservation, ReservationView } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { closeEmptyBill } from "../../service";
import { withTx } from "../../transaction";
import { canMarkNoShow, nextStatus } from "../domain/reservation";
import { completeReservationOfBill, endBookedReservation } from "../repositories/ending";
import {
  findReservation,
  lockReservation,
  type ReservationRow,
} from "../repositories/reservations";
import {
  BOOK,
  recordReservation,
  RESERVATION_NOT_FOUND,
  reservationChanged,
  reservationViewFor,
  SEAT,
} from "./shared";

/**
 * How a reservation ends (FEATURE-0504; EPIC-05/D9, D10): staff cancel it
 * or mark it a no-show while it is booked, mark a seated party "Left
 * without ordering", and a seated one completes when its bill closes.
 */

const NOT_BOOKED: DomainError = {
  code: "conflict",
  message: "Only a booked reservation can be cancelled or marked a no-show",
  details: { reason: "not_booked" },
};
const NOT_STARTED: DomainError = {
  code: "conflict",
  message: "A reservation can be marked a no-show only once its start time has passed",
  details: { reason: "not_started" },
};
const NOT_SEATED: DomainError = {
  code: "conflict",
  message: "Only a seated reservation can be marked left without ordering",
};

/** The reservation as it is now, in the caller's transaction. */
async function viewOf(ctx: Ctx, tx: Tx, id: string): Promise<ReservationView> {
  const row = await findReservation(tx, id);
  if (!row) throw new Error(`Reservation ${id} vanished inside its transaction`);
  return reservationViewFor(ctx, row);
}

/** What the audit entry keeps of a reservation that ends while booked (D14). */
function bookedEntry(row: ReservationRow) {
  return {
    status: row.status,
    guestName: row.guestName,
    phone: row.phone,
    partySize: row.partySize,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    tableId: row.tableId,
    sectionId: row.sectionId,
  };
}

/**
 * Ends a booked reservation as `cancelled` or `no_show`, under its row lock
 * (D2): the window, and so the table, is free at once (D5). Audited and
 * signalled in the same transaction (D13, D14).
 */
async function endBooked(
  ctx: Ctx,
  id: string,
  status: "cancelled" | "no_show",
  note: string | null,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, BOOK);
  if (!isUuid(id)) return err(RESERVATION_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<ReservationView, DomainError>> => {
    const row = await lockReservation(tx, id);
    if (!row) return err(RESERVATION_NOT_FOUND);
    const action = status === "cancelled" ? "cancel" : "no_show";
    if (nextStatus(row.status, action) === null) return err(NOT_BOOKED);
    const now = ctx.clock.now();
    if (status === "no_show" && !canMarkNoShow(row, now)) return err(NOT_STARTED);

    const ended = await endBookedReservation(tx, id, status, now);
    if (!ended.ok) return ended;
    await recordReservation(
      ctx,
      tx,
      status === "cancelled" ? "reservation.cancelled" : "reservation.no-show",
      row,
      bookedEntry(row),
      status === "cancelled" ? { status, note } : { status },
    );
    reservationChanged(ctx, id);
    return ok(await viewOf(ctx, tx, id));
  });
}

/**
 * Cancels a booked reservation, at any time before seating
 * (`lounge.reservation.book`; D10, spec "Guest cancels"). The note is kept
 * in the `reservation.cancelled` entry only. A seated, completed, cancelled
 * or no-show reservation is refused with `not_booked`.
 */
export function cancelReservation(
  ctx: Ctx,
  id: string,
  input: CancelReservation,
): Promise<Result<ReservationView, DomainError>> {
  const note = input.note?.trim() || null;
  return endBooked(ctx, id, "cancelled", note);
}

/**
 * Marks a booked reservation a no-show once its start has passed by
 * `ctx.clock` (`lounge.reservation.book`; D10, specs "Guest does not come"
 * and "No-show before the start"); earlier is refused with `not_started`.
 * Nothing marks no-shows on its own.
 */
export function markNoShow(ctx: Ctx, id: string): Promise<Result<ReservationView, DomainError>> {
  return endBooked(ctx, id, "no_show", null);
}

/**
 * Completes the reservation seated on this bill, inside the caller's
 * transaction, which has just closed the bill (D9): `billing` calls it when
 * the last part is paid, when a charge settles (both through `payPart`) and
 * when the bill is voided; "Left without ordering" calls it after
 * `closeEmptyBill`. A no-op for a bill with no seated reservation. It checks
 * no permission and runs whatever the `lounge` flag says, because the rows
 * exist (D12). Not audited, as closing a bill is not; signals
 * `reservation.changed` (D13). Answers the completed reservation's id.
 */
export async function endWithBill(
  ctx: Pick<Ctx, "clock" | "events">,
  tx: Tx,
  billId: string,
): Promise<string | null> {
  const id = await completeReservationOfBill(tx, billId, ctx.clock.now());
  if (id !== null) reservationChanged(ctx, id);
  return id;
}

/**
 * "Left without ordering" (`lounge.reservation.seat`; D9, spec "Left
 * without ordering"): a seated party left before any round was sent. The
 * service module closes the empty bill (`voided`, "Left without ordering";
 * `bill_has_rounds` when a round was sent), which frees the table and lets
 * the day close (DEC-0008), and `endWithBill` completes the reservation.
 * Audited as `reservation.left`, not `bill.voided`.
 *
 * The bill is locked before the reservation, as when a bill is paid, so the
 * two never wait on each other.
 */
export async function leftWithoutOrdering(
  ctx: Ctx,
  id: string,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, SEAT);
  if (!isUuid(id)) return err(RESERVATION_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<ReservationView, DomainError>> => {
    const row = await findReservation(tx, id);
    if (!row) return err(RESERVATION_NOT_FOUND);
    if (row.status !== "seated" || row.billId === null) return err(NOT_SEATED);
    const billId = row.billId;

    const closed = await closeEmptyBill(ctx, tx, billId);
    if (!closed.ok) return closed.error.code === "record_changed" ? err(NOT_SEATED) : closed;
    // The bill was open under its lock, so its reservation was still seated.
    if ((await endWithBill(ctx, tx, billId)) !== id) {
      throw new Error(`Reservation ${id} was not seated on bill ${billId}`);
    }
    await recordReservation(
      ctx,
      tx,
      "reservation.left",
      row,
      { status: "seated", billId, tableId: row.tableId },
      { status: "completed", billId, billStatus: "voided" },
    );
    return ok(await viewOf(ctx, tx, id));
  });
}
