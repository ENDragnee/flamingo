import type { IdDocumentType } from "@waldo/contracts";
import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";
import { addDays, dateOf, dbDate, type LocalDate } from "../domain/dates";
import { findBooking, findFolio, type BookingRow, type FolioRow } from "./records";

/**
 * Stays' queries (EPIC-06/D11 to D15): the writes of check-in, check-out,
 * the departure change and the move, and the night audit's list. Each
 * booking write is conditional on the status and version it read (DEC-0020).
 */

/** Sets the guest's ID document at check-in (D11). */
export async function setGuestId(
  tx: Tx,
  guestId: string,
  id: { idDocumentType: IdDocumentType; idNumber: string },
): Promise<void> {
  await tx.guest.update({
    where: { id: guestId },
    data: { idDocumentType: id.idDocumentType, idNumber: id.idNumber },
  });
}

/**
 * `booked → checked_in` in the room, from `checkInDate` (moved to the night
 * in progress for a late arrival), with who and when (D11,
 * `booking_stay_shape`).
 */
export async function markCheckedIn(
  tx: Tx,
  booking: { id: string; version: number },
  change: { roomId: string; checkInDate: LocalDate; at: Date; actorId: string },
): Promise<Result<BookingRow, RecordChanged>> {
  const updated = await conditionalUpdate(tx.booking, {
    where: { id: booking.id, status: "booked", version: booking.version },
    data: {
      status: "checked_in",
      roomId: change.roomId,
      checkInDate: dbDate(change.checkInDate),
      checkedInAt: change.at,
      checkedInById: change.actorId,
      version: { increment: 1 },
    },
  });
  if (!updated.ok) return updated;
  return ok(await bookingAfter(tx, booking.id));
}

/** Opens a stay's folio (D11). */
export async function openFolio(tx: Tx, bookingId: string, at: Date): Promise<{ id: string }> {
  return tx.folio.create({ data: { bookingId, openedAt: at }, select: { id: true } });
}

/**
 * The last night posted on a folio, reversed or not, or `null` with none:
 * an early departure ends the day after it (D13).
 */
export async function lastNightPosted(tx: Tx, folioId: string): Promise<LocalDate | null> {
  const line = await tx.folioLine.findFirst({
    where: { folioId, kind: "night" },
    orderBy: { nightDate: "desc" },
    select: { nightDate: true },
  });
  return line?.nightDate ? dateOf(line.nightDate) : null;
}

/** `checked_in → checked_out`, with who and when and the departure the stay ended on (D13). */
export async function markCheckedOut(
  tx: Tx,
  booking: { id: string; version: number },
  change: { checkOutDate: LocalDate; at: Date; actorId: string },
): Promise<Result<BookingRow, RecordChanged>> {
  const updated = await conditionalUpdate(tx.booking, {
    where: { id: booking.id, status: "checked_in", version: booking.version },
    data: {
      status: "checked_out",
      checkOutDate: dbDate(change.checkOutDate),
      checkedOutAt: change.at,
      checkedOutById: change.actorId,
      version: { increment: 1 },
    },
  });
  if (!updated.ok) return updated;
  return ok(await bookingAfter(tx, booking.id));
}

/** `open → closed` with `closedAt` (D13, `folio_closed_at`). */
export async function closeFolio(
  tx: Tx,
  folioId: string,
  at: Date,
): Promise<Result<FolioRow, RecordChanged>> {
  const updated = await conditionalUpdate(tx.folio, {
    where: { id: folioId, status: "open" },
    data: { status: "closed", closedAt: at },
  });
  if (!updated.ok) return updated;
  return ok(await folioAfter(tx, folioId));
}

/**
 * A checked-in stay's new room, rate type and departure (D14, D15), each
 * only when given. `booking_room_no_overlap` backs the caller's clash check.
 */
export async function changeStay(
  tx: Tx,
  booking: { id: string; version: number },
  change: { roomId?: string; roomTypeId?: string; checkOutDate?: LocalDate },
): Promise<Result<BookingRow, RecordChanged>> {
  const updated = await conditionalUpdate(tx.booking, {
    where: { id: booking.id, status: "checked_in", version: booking.version },
    data: {
      ...(change.roomId === undefined ? {} : { roomId: change.roomId }),
      ...(change.roomTypeId === undefined ? {} : { roomTypeId: change.roomTypeId }),
      ...(change.checkOutDate === undefined ? {} : { checkOutDate: dbDate(change.checkOutDate) }),
      version: { increment: 1 },
    },
  });
  if (!updated.ok) return updated;
  return ok(await bookingAfter(tx, booking.id));
}

/** A move's row, the room's history beside its status log (D15). */
export async function recordMove(
  tx: Tx,
  move: {
    bookingId: string;
    fromRoomId: string;
    toRoomId: string;
    reason: string | null;
    actorId: string;
    at: Date;
  },
): Promise<void> {
  await tx.roomMove.create({ data: move });
}

/**
 * The checked-in stays with an open folio that may have a night due and not
 * posted (D12): those whose stay has begun by `currentNight` and has not
 * ended, with fewer night lines than nights due. The job posts each in its
 * own transaction, and `postDueNights` decides which nights.
 */
export async function staysWithNightsDue(
  db: Db | Tx,
  currentNight: LocalDate,
): Promise<{ bookingId: string; folioId: string }[]> {
  const rows = await db.$queryRaw<{ bookingId: string; folioId: string }[]>`
    SELECT b."id"::text AS "bookingId", f."id"::text AS "folioId"
    FROM "Booking" b
    JOIN "Folio" f ON f."bookingId" = b."id" AND f."status" = 'open'
    WHERE b."status" = 'checked_in'
      AND b."checkInDate" <= ${currentNight}::date
      AND (
        SELECT count(*) FROM "FolioLine" l
        WHERE l."folioId" = f."id" AND l."kind" = 'night'
          AND l."nightDate" >= b."checkInDate"
          AND l."nightDate" <= LEAST(${currentNight}::date, b."checkOutDate" - 1)
      ) < (LEAST(${addDays(currentNight, 1)}::date, b."checkOutDate") - b."checkInDate")
    ORDER BY b."id"`;
  return rows;
}

/**
 * The `night-audit` job's advisory lock for this transaction; `false` when
 * another run has it (D12).
 */
export async function tryLockNightAudit(tx: Tx): Promise<boolean> {
  const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:night-audit')) AS locked`;
  return lock?.locked ?? false;
}

async function bookingAfter(tx: Tx, id: string): Promise<BookingRow> {
  const row = await findBooking(tx, id);
  if (!row) throw new Error(`Booking ${id} vanished inside its own transaction`);
  return row;
}

async function folioAfter(tx: Tx, id: string): Promise<FolioRow> {
  const row = await findFolio(tx, id);
  if (!row) throw new Error(`Folio ${id} vanished inside its own transaction`);
  return row;
}
