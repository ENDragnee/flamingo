import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import { newId, type Result } from "@waldo/shared";
import { dbDate, type LocalDate } from "../domain/dates";
import { BOOKING_SELECT, ROOM_TYPE_SELECT, type BookingRow, type RoomTypeRow } from "./records";

/**
 * Bookings' queries (FEATURE-0603; EPIC-06/D7 to D10): the guest and the
 * booking rows a create or a change writes, the ending of a booked booking,
 * and the room types availability lists. The counts and the clash are in
 * `availability.ts`, the locks in `records.ts`.
 */

/** The guest's details as a booking takes them (D8, D9). */
export interface GuestData {
  fullName: string;
  surname: string;
  phone: string;
}

/** Both or neither (`guest_id_document`); a correction after check-in (D9). */
export interface GuestIdData {
  idDocumentType: string;
  idNumber: string;
}

/** What a booking holds of its stay (D8). `roomId` is `null` for "any {type}". */
export interface StayData {
  roomTypeId: string;
  roomId: string | null;
  guests: number;
  checkInDate: LocalDate;
  checkOutDate: LocalDate;
  note: string | null;
}

const stayColumns = (stay: StayData) => ({
  roomTypeId: stay.roomTypeId,
  roomId: stay.roomId,
  guests: stay.guests,
  checkInDate: dbDate(stay.checkInDate),
  checkOutDate: dbDate(stay.checkOutDate),
  note: stay.note,
});

/**
 * Saves a new guest and their `booked` booking (D8).
 * `booking_room_no_overlap` may refuse it (`isRoomOverlapViolation`).
 */
export async function insertBooking(
  tx: Tx,
  data: { guest: GuestData; stay: StayData; createdById: string },
): Promise<BookingRow> {
  const guest = await tx.guest.create({
    data: { id: newId(), ...data.guest },
    select: { id: true },
  });
  return tx.booking.create({
    data: {
      id: newId(),
      guestId: guest.id,
      status: "booked",
      createdById: data.createdById,
      ...stayColumns(data.stay),
    },
    select: BOOKING_SELECT,
  });
}

/**
 * Saves a booking's new stay while it is still `booked` at `version`, and
 * bumps the version (D9, DEC-0020); `RECORD_CHANGED` otherwise.
 * `booking_room_no_overlap` may refuse it.
 */
export function updateBookedStay(
  tx: Tx,
  id: string,
  version: number,
  stay: StayData,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.booking, {
    where: { id, version, status: "booked" },
    data: { ...stayColumns(stay), version: { increment: 1 } },
  });
}

/**
 * Bumps a live booking's version at `version`, for a change that touches
 * only its guest (D9); `RECORD_CHANGED` otherwise.
 */
export function touchLiveBooking(
  tx: Tx,
  id: string,
  version: number,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.booking, {
    where: { id, version, status: { in: ["booked", "checked_in"] } },
    data: { version: { increment: 1 } },
  });
}

/** Writes the guest's details, and their ID when given (D9). */
export async function updateGuest(
  tx: Tx,
  guestId: string,
  guest: GuestData,
  id: GuestIdData | null,
): Promise<void> {
  await tx.guest.update({
    where: { id: guestId },
    data: { ...guest, ...(id ?? {}) },
    select: { id: true },
  });
}

/**
 * Ends a `booked` booking as `cancelled` or `no_show`, with `endedAt` in
 * the same update (`booking_ended_at`, D10); `RECORD_CHANGED` when it is no
 * longer booked.
 */
export function endBookedBooking(
  tx: Tx,
  id: string,
  status: "cancelled" | "no_show",
  endedAt: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.booking, {
    where: { id, status: "booked" },
    data: { status, endedAt, version: { increment: 1 } },
  });
}

/** Every room type by name, or the one asked for (availability, D7). */
export function listRoomTypes(db: Db | Tx, roomTypeId?: string): Promise<RoomTypeRow[]> {
  return db.roomType.findMany({
    where: roomTypeId === undefined ? {} : { id: roomTypeId },
    select: ROOM_TYPE_SELECT,
    orderBy: { name: "asc" },
  });
}
