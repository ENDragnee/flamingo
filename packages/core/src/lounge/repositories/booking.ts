import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import { newId, type Result } from "@waldo/shared";
import type { ReservationWindow } from "../domain/reservation";
import { RESERVATION_SELECT, type ReservationRow } from "./reservations";

/**
 * Booking's queries (FEATURE-0502; EPIC-05/D3 to D7): the place a booking
 * names, the clash on a table, the section-full count and the writes.
 */

/** A live table, as a booking reads it under `lockLiveTable`. */
export interface PlaceTable {
  id: string;
  label: string;
  seats: number;
  sectionId: string;
}

/** A live section, read `FOR SHARE` as a table is (D3). */
export interface PlaceSection {
  id: string;
  name: string;
}

/**
 * The live table, locked until commit; `null` when it is removed or unknown.
 * It cannot be removed while the booking is saved, and bookings for one
 * table queue here (D5): the later one then finds the clash in `findClash`.
 * Sharing the lock would let both past that check, to wait on each other at
 * `reservation_no_overlap` until Postgres cancels one as a deadlock. `NO KEY`,
 * so a bill opened on the table (its foreign key) does not wait.
 */
export async function lockLiveTable(tx: Tx, id: string): Promise<PlaceTable | null> {
  const rows = await tx.$queryRaw<PlaceTable[]>`
    SELECT "id", "label", "seats", "sectionId" FROM "DiningTable"
    WHERE "id" = ${id}::uuid AND "removedAt" IS NULL FOR NO KEY UPDATE`;
  return rows[0] ?? null;
}

/** The live section, locked against removal until commit; `null` when it is removed or unknown. */
export async function lockLiveSection(tx: Tx, id: string): Promise<PlaceSection | null> {
  const rows = await tx.$queryRaw<PlaceSection[]>`
    SELECT "id", "name" FROM "Section"
    WHERE "id" = ${id}::uuid AND "removedAt" IS NULL FOR SHARE`;
  return rows[0] ?? null;
}

/** The booking a clash names (`details.clash`, D5). */
export interface ClashRow {
  id: string;
  guestName: string;
  startsAt: Date;
  endsAt: Date;
  table: { label: string } | null;
}

/**
 * The first live reservation on `tableId` whose window meets `window`,
 * other than `exceptId` (the one being changed), or `null` (D5). Uses the
 * `(tableId, startsAt)` index.
 */
export function findClash(
  db: Db | Tx,
  tableId: string,
  window: ReservationWindow,
  exceptId?: string,
): Promise<ClashRow | null> {
  return db.reservation.findFirst({
    where: {
      tableId,
      status: { in: ["booked", "seated"] },
      startsAt: { lt: window.endsAt },
      endsAt: { gt: window.startsAt },
      ...(exceptId !== undefined && { id: { not: exceptId } }),
    },
    orderBy: { startsAt: "asc" },
    select: {
      id: true,
      guestName: true,
      startsAt: true,
      endsAt: true,
      table: { select: { label: true } },
    },
  });
}

/**
 * How full a section looks for `window` (D6): its live tables, and the live
 * reservations in it whose windows meet `window`: section bookings, and
 * bookings on its live tables. `exceptId` is the one being changed.
 */
export async function sectionLoad(
  tx: Tx,
  sectionId: string,
  window: ReservationWindow,
  exceptId?: string,
): Promise<{ tables: number; reservations: number }> {
  // One after the other: inside a transaction they share a connection.
  const tables = await tx.diningTable.count({
    where: { sectionId, removedAt: null },
  });
  const reservations = await tx.reservation.count({
    where: {
      status: { in: ["booked", "seated"] },
      startsAt: { lt: window.endsAt },
      endsAt: { gt: window.startsAt },
      OR: [{ sectionId }, { table: { sectionId, removedAt: null } }],
      ...(exceptId !== undefined && { id: { not: exceptId } }),
    },
  });
  return { tables, reservations };
}

/** What a booking stores (D2, D3). Exactly one of `tableId` and `sectionId`. */
export interface BookingData extends ReservationWindow {
  guestName: string;
  phone: string;
  partySize: number;
  tableId: string | null;
  sectionId: string | null;
  note: string | null;
  overCapacityOk: boolean;
}

/** Saves a new booked reservation. `reservation_no_overlap` may refuse it (`isOverlapViolation`). */
export function insertReservation(
  tx: Tx,
  data: BookingData & { createdById: string },
): Promise<ReservationRow> {
  return tx.reservation.create({
    data: { id: newId(), status: "booked", ...data },
    select: RESERVATION_SELECT,
  });
}

/**
 * Saves a booked reservation's new details while it is still booked at
 * `version`, and bumps the version (D7, DEC-0020); `RECORD_CHANGED` otherwise.
 */
export function updateBooking(
  tx: Tx,
  id: string,
  version: number,
  data: BookingData,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.reservation, {
    where: { id, version, status: "booked" },
    data: { ...data, version: { increment: 1 } },
  });
}
