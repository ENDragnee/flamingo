import type { ReservationPrefill, RoomPrefill } from "@waldo/contracts";
import { dateOf, surnameFrom } from "../../inn";
import { localDateOf, localTimeOf } from "../../lounge";

/**
 * What the booking and reservation forms start from when front desk
 * confirms a request (EPIC-08/D9). Front desk may change anything before
 * saving; the inn's and the lounge's own rules then decide (D11).
 */

/** The facts of a room request the booking form uses. */
export interface RoomRequestFacts {
  guestName: string;
  phone: string;
  partySize: number;
  checkInDate: Date;
  checkOutDate: Date;
  roomTypeId: string | null;
  note: string | null;
}

/**
 * The inn's `CreateBooking` fields: the name, its last word as the surname
 * (as EPIC-06/D8's form does), the phone, guests, dates, the type when one
 * was chosen and the note.
 */
export function roomPrefill(request: RoomRequestFacts): RoomPrefill {
  return {
    fullName: request.guestName,
    surname: surnameFrom(request.guestName),
    phone: request.phone,
    guests: request.partySize,
    checkInDate: dateOf(request.checkInDate),
    checkOutDate: dateOf(request.checkOutDate),
    ...(request.roomTypeId === null ? {} : { roomTypeId: request.roomTypeId }),
    ...(request.note === null ? {} : { note: request.note }),
  };
}

/** The facts of a lounge request the reservation form uses. */
export interface LoungeRequestFacts {
  guestName: string;
  phone: string;
  partySize: number;
  startsAt: Date;
  sectionId: string | null;
  note: string | null;
}

/**
 * The lounge's `CreateReservation` fields: name, phone, party, the local
 * date and time, the default length, the section when one was chosen and
 * the note. With no section front desk picks a table or a section.
 */
export function reservationPrefill(
  request: LoungeRequestFacts,
  timeZone: string,
  defaultMinutes: number,
): ReservationPrefill {
  return {
    guestName: request.guestName,
    phone: request.phone,
    partySize: request.partySize,
    date: localDateOf(request.startsAt, timeZone),
    time: localTimeOf(request.startsAt, timeZone),
    minutes: defaultMinutes,
    ...(request.sectionId === null ? {} : { sectionId: request.sectionId }),
    ...(request.note === null ? {} : { note: request.note }),
  };
}
