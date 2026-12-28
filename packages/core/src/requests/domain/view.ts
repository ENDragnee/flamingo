import type {
  BookingStatus,
  RequestAvailability,
  RequestKind,
  RequestStatus,
  RequestView,
  ReservationStatus,
} from "@waldo/contracts";
import { dateOf, daysBetween } from "../../inn";
import { localDateOf, localTimeOf } from "../../lounge";
import { localStart, stayRange } from "./notice";
import { datePassed } from "./request";

/**
 * The request as front desk sees it (EPIC-08/D9). The queue, one request,
 * confirm and decline all answer it, so it is shared.
 */

const named = (row: { id: string; name: string } | null) =>
  row ? { id: row.id, name: row.name } : null;

/** A request row with the names its view shows. */
export interface RequestViewRecord {
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  guestName: string;
  phone: string;
  partySize: number;
  note: string | null;
  checkInDate: Date | null;
  checkOutDate: Date | null;
  startsAt: Date | null;
  declineReason: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  version: number;
  roomType: { id: string; name: string } | null;
  section: { id: string; name: string } | null;
  decidedBy: { id: string; name: string } | null;
  booking: {
    id: string;
    status: BookingStatus;
    checkInDate: Date;
    checkOutDate: Date;
    guest: { fullName: string };
  } | null;
  reservation: {
    id: string;
    status: ReservationStatus;
    guestName: string;
    startsAt: Date;
  } | null;
}

/** A linked booking's label: "Abebe Kebede, 12–14 Jan". */
export function bookingLabel(booking: NonNullable<RequestViewRecord["booking"]>): string {
  const range = stayRange(dateOf(booking.checkInDate), dateOf(booking.checkOutDate));
  return `${booking.guest.fullName}, ${range}`;
}

/** A linked reservation's label: "Saba Tesfaye, Sat 20 Jan 20:00". */
export function reservationLabel(
  reservation: NonNullable<RequestViewRecord["reservation"]>,
  timeZone: string,
): string {
  return `${reservation.guestName}, ${localStart(reservation.startsAt, timeZone)}`;
}

/**
 * The view of `record` at `now`. `availability` is the queue's hint for an
 * open request (D10), and `null` otherwise; `datePassed` is worked out here
 * (D3).
 */
export function toRequestView(
  record: RequestViewRecord,
  options: { now: Date; timeZone: string; availability?: RequestAvailability | null },
): RequestView {
  const { now, timeZone } = options;
  const room =
    record.kind === "room" && record.checkInDate && record.checkOutDate
      ? {
          checkInDate: dateOf(record.checkInDate),
          checkOutDate: dateOf(record.checkOutDate),
          nights: daysBetween(dateOf(record.checkInDate), dateOf(record.checkOutDate)),
          roomType: named(record.roomType),
        }
      : null;
  const lounge =
    record.kind === "lounge" && record.startsAt
      ? {
          date: localDateOf(record.startsAt, timeZone),
          time: localTimeOf(record.startsAt, timeZone),
          startsAt: record.startsAt.toISOString(),
          section: named(record.section),
        }
      : null;
  return {
    id: record.id,
    kind: record.kind,
    status: record.status,
    guestName: record.guestName,
    phone: record.phone,
    partySize: record.partySize,
    note: record.note,
    room,
    lounge,
    createdAt: record.createdAt.toISOString(),
    datePassed: datePassed(record, now, timeZone),
    availability: record.status === "open" ? (options.availability ?? null) : null,
    decidedBy: named(record.decidedBy),
    decidedAt: record.decidedAt?.toISOString() ?? null,
    declineReason: record.declineReason,
    booking: record.booking
      ? {
          id: record.booking.id,
          status: record.booking.status,
          label: bookingLabel(record.booking),
        }
      : null,
    reservation: record.reservation
      ? {
          id: record.reservation.id,
          status: record.reservation.status,
          label: reservationLabel(record.reservation, timeZone),
        }
      : null,
    version: record.version,
  };
}
