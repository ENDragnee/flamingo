import type {
  BookingStatus,
  BookingView,
  BookingWithContactView,
  FolioLineKind,
  FolioLineView,
  FolioStatus,
  FolioView,
  IdDocumentType,
  PaymentMethod,
  RoomStatus,
  RoomView,
} from "@waldo/contracts";
import { dateOf, daysBetween } from "./dates";
import { folioBalance } from "./rules";

/**
 * The inn's rows as the API shows them (EPIC-06/D16, D22). The guest's phone
 * and ID are in a view only when the caller asks for the contact, which only
 * `inn.booking.manage` does.
 */

const named = (row: { id: string; name: string }) => ({ id: row.id, name: row.name });

/** What the booking view reads; `repositories/records.ts` selects it. */
export interface BookingRecord {
  id: string;
  guests: number;
  checkInDate: Date;
  checkOutDate: Date;
  status: BookingStatus;
  note: string | null;
  createdAt: Date;
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  endedAt: Date | null;
  version: number;
  guest: {
    id: string;
    fullName: string;
    surname: string;
    phone: string;
    idDocumentType: string | null;
    idNumber: string | null;
  };
  roomType: { id: string; name: string };
  room: { id: string; number: string } | null;
  createdBy: { id: string; name: string };
  folio: { id: string } | null;
}

/** A booking without the guest's phone and ID. */
export function toBookingView(row: BookingRecord): BookingView;
/** With `contact`, the guest's phone and ID too (`inn.booking.manage`, D22). */
export function toBookingView(
  row: BookingRecord,
  options: { contact: true },
): BookingWithContactView;
export function toBookingView(
  row: BookingRecord,
  options: { contact: boolean },
): BookingView | BookingWithContactView;
export function toBookingView(
  row: BookingRecord,
  options: { contact: boolean } = { contact: false },
): BookingView | BookingWithContactView {
  const checkInDate = dateOf(row.checkInDate);
  const checkOutDate = dateOf(row.checkOutDate);
  const view: BookingView = {
    id: row.id,
    guest: { id: row.guest.id, fullName: row.guest.fullName, surname: row.guest.surname },
    guests: row.guests,
    checkInDate,
    checkOutDate,
    nights: daysBetween(checkInDate, checkOutDate),
    roomType: named(row.roomType),
    room: row.room ? { id: row.room.id, number: row.room.number } : null,
    status: row.status,
    note: row.note,
    folioId: row.folio?.id ?? null,
    createdBy: named(row.createdBy),
    createdAt: row.createdAt.toISOString(),
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    checkedOutAt: row.checkedOutAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    version: row.version,
  };
  if (!options.contact) return view;
  return {
    ...view,
    guest: {
      ...view.guest,
      phone: row.guest.phone,
      idDocumentType: row.guest.idDocumentType as IdDocumentType | null,
      idNumber: row.guest.idNumber,
    },
  };
}

/** What the room view reads. */
export interface RoomRecord {
  id: string;
  number: string;
  floor: number;
  status: RoomStatus;
  outOfOrderNote: string | null;
  version: number;
  roomType: { id: string; name: string };
}

export function toRoomView(row: RoomRecord): RoomView {
  return {
    id: row.id,
    number: row.number,
    floor: row.floor,
    roomType: named(row.roomType),
    status: row.status,
    outOfOrderNote: row.outOfOrderNote,
    version: row.version,
  };
}

/** What a folio line's view reads. */
export interface FolioLineRecord {
  id: string;
  kind: FolioLineKind;
  description: string;
  amount: number;
  nightDate: Date | null;
  paymentId: string | null;
  payment: { reference: string | null } | null;
  reversesId: string | null;
  reason: string | null;
  postedAt: Date;
  postedBy: { id: string; name: string } | null;
}

/** What the folio view reads: the folio, its booking and its lines in the order posted. */
export interface FolioRecord {
  id: string;
  status: FolioStatus;
  openedAt: Date;
  closedAt: Date | null;
  booking: {
    id: string;
    status: BookingStatus;
    checkInDate: Date;
    checkOutDate: Date;
    guest: { id: string; fullName: string; surname: string };
    room: { id: string; number: string } | null;
  };
  lines: FolioLineRecord[];
}

export function toFolioLineView(line: FolioLineRecord, reversed: boolean): FolioLineView {
  return {
    id: line.id,
    kind: line.kind,
    description: line.description,
    amount: line.amount,
    nightDate: line.nightDate ? dateOf(line.nightDate) : null,
    paymentId: line.paymentId,
    reference: line.payment?.reference ?? null,
    reversesId: line.reversesId,
    reason: line.reason,
    postedBy: line.postedBy ? named(line.postedBy) : null,
    postedAt: line.postedAt.toISOString(),
    reversed,
  };
}

/**
 * The folio with its balance (D16); `pendingCharge` is the gateway charge
 * waiting on it, if any. It has no phone or ID.
 */
export function toFolioView(
  row: FolioRecord,
  pendingCharge: { id: string; method: PaymentMethod; amount: number; expiresAt: Date } | null,
): FolioView {
  const reversed = new Set(row.lines.flatMap((line) => (line.reversesId ? [line.reversesId] : [])));
  const { guest, room } = row.booking;
  return {
    id: row.id,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    booking: {
      id: row.booking.id,
      guest: { id: guest.id, fullName: guest.fullName, surname: guest.surname },
      room: room ? { id: room.id, number: room.number } : null,
      checkInDate: dateOf(row.booking.checkInDate),
      checkOutDate: dateOf(row.booking.checkOutDate),
      status: row.booking.status,
    },
    lines: row.lines.map((line) => toFolioLineView(line, reversed.has(line.id))),
    balance: folioBalance(row.lines),
    pendingCharge: pendingCharge
      ? {
          id: pendingCharge.id,
          method: pendingCharge.method,
          amount: pendingCharge.amount,
          expiresAt: pendingCharge.expiresAt.toISOString(),
        }
      : null,
  };
}
