import { REQUEST_MESSAGES } from "@waldo/contracts";
import { dateOf, shortDate, type LocalDate } from "../../inn";
import { localDateOf, localTimeOf } from "../../lounge";

/**
 * What front desk is told of a new request (EPIC-08/D15), and the texts a
 * guest reads that name Flamingo's phone (D5, D7).
 */

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const guests = (count: number) => `${count} ${count === 1 ? "guest" : "guests"}`;

/** "12–14 Jan", or "30 Jan–2 Feb" across months. */
export function stayRange(checkIn: LocalDate, checkOut: LocalDate): string {
  const sameMonth = checkIn.slice(0, 7) === checkOut.slice(0, 7);
  if (sameMonth) return `${Number(checkIn.slice(8, 10))}–${shortDate(checkOut)}`;
  return `${shortDate(checkIn)}–${shortDate(checkOut)}`;
}

/** "Sat 20 Jan 20:00", the venue's local start. */
export function localStart(startsAt: Date, timeZone: string): string {
  const date = localDateOf(startsAt, timeZone);
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  return `${weekday} ${shortDate(date)} ${localTimeOf(startsAt, timeZone)}`;
}

/** The facts the title names. */
export type NoticeFacts =
  | {
      kind: "room";
      guestName: string;
      partySize: number;
      checkInDate: Date;
      checkOutDate: Date;
    }
  | { kind: "lounge"; guestName: string; partySize: number; startsAt: Date };

/**
 * The `booking_request` notification's title (D15; spec "New request
 * reaches front desk"): "Room request: Abebe Kebede, 12–14 Jan, 2 guests"
 * or "Table request: Saba Tesfaye, Sat 20 Jan 20:00, 6 guests".
 */
export function requestNoticeTitle(request: NoticeFacts, timeZone: string): string {
  if (request.kind === "room") {
    const range = stayRange(dateOf(request.checkInDate), dateOf(request.checkOutDate));
    return `Room request: ${request.guestName}, ${range}, ${guests(request.partySize)}`;
  }
  const start = localStart(request.startsAt, timeZone);
  return `Table request: ${request.guestName}, ${start}, ${guests(request.partySize)}`;
}

/** The notification's link: the request on the requests screen. */
export function requestHref(id: string): string {
  return `/requests/${id}`;
}

/** "Online requests are closed. Please call Flamingo on {phone}." (D7), without the phone when unset. */
export function closedMessage(sitePhone: string | null): string {
  return sitePhone
    ? REQUEST_MESSAGES.closed.replace("{phone}", sitePhone)
    : REQUEST_MESSAGES.closedNoPhone;
}

/** "You have sent 5 requests in 24 hours. Please call Flamingo on {phone} instead." (D5). */
export function phoneLimitMessage(limit: number, sitePhone: string | null): string {
  const text = sitePhone ? REQUEST_MESSAGES.phoneLimit : REQUEST_MESSAGES.phoneLimitNoPhone;
  return text.replace("{limit}", String(limit)).replace("{phone}", sitePhone ?? "");
}

/** "A Deluxe room takes at most 3 guests" (D4). */
export function typeTooSmallMessage(typeName: string, maxGuests: number): string {
  return REQUEST_MESSAGES.typeTooSmall
    .replace("{type}", typeName)
    .replace("{max}", String(maxGuests));
}

/** "Our rooms take at most 4 guests. Please call us for a group" (D4). */
export function roomsTooSmallMessage(maxGuests: number): string {
  return REQUEST_MESSAGES.roomsTooSmall.replace("{max}", String(maxGuests));
}
