import type {
  Availability,
  BookingWithContact,
  CreateBooking,
  RoomBoard,
  UpdateBooking,
} from "@waldo/api-client";
import {
  createBookingSchema,
  MAX_BOOKING_DAYS_AHEAD,
  MAX_STAY_NIGHTS,
  nightsBetween,
} from "@waldo/contracts";
import { refusalOf, refusalReason, isGone, type Refusal } from "@/shared/api-refusal";
import { dateText, stayText } from "@/shared/inn-words";
import { placeText } from "./bookings";

/** Messages by field, named as the server names them. */
export type Problems = Readonly<Record<string, string>>;

/** The booking as typed. */
export interface BookingDraft {
  fullName: string;
  /** `null` while it is the last word of the name (EPIC-06/D8). */
  surname: string | null;
  phone: string;
  guests: string;
  checkInDate: string;
  checkOutDate: string;
  roomTypeId: string | null;
  /** One room of the type, or `null` for any. Its number is kept for when it stops being free. */
  room: { id: string; number: string } | null;
  note: string;
}

/** The date `days` after a "YYYY-MM-DD" one, or "" when that is no date. */
export function daysAfter(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(moved.getTime())) return "";
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** One night from today, which is the API's: the browser's clock decides nothing. */
export const newDraft = ({ today }: Pick<RoomBoard, "today">): BookingDraft => ({
  fullName: "",
  surname: null,
  phone: "",
  guests: "1",
  checkInDate: today,
  checkOutDate: daysAfter(today, 1),
  roomTypeId: null,
  room: null,
  note: "",
});

const lastWord = (name: string): string => name.trim().split(/\s+/).at(-1) ?? "";

export const surnameOf = ({ fullName, surname }: BookingDraft): string =>
  surname ?? lastWord(fullName);

export const draftOf = ({ guest, ...booking }: BookingWithContact): BookingDraft => ({
  fullName: guest.fullName,
  // One that was filled in keeps following the name.
  surname: guest.surname === lastWord(guest.fullName) ? null : guest.surname,
  phone: guest.phone,
  guests: String(booking.guests),
  checkInDate: booking.checkInDate,
  checkOutDate: booking.checkOutDate,
  roomTypeId: booking.roomType.id,
  room: booking.room,
  note: booking.note ?? "",
});

/** The draft with another check-in date; a check-out it would pass moves to the day after. */
export const withCheckIn = (
  { checkOutDate }: Pick<BookingDraft, "checkOutDate">,
  checkInDate: string,
): Pick<BookingDraft, "checkInDate" | "checkOutDate"> => ({
  checkInDate,
  checkOutDate:
    checkInDate && checkOutDate <= checkInDate ? daysAfter(checkInDate, 1) : checkOutDate,
});

type Dates = Pick<BookingDraft, "checkInDate" | "checkOutDate">;

/** What is wrong with the dates by themselves. Whether they have passed is the API's to say. */
function dateProblems({ checkInDate, checkOutDate }: Dates): Problems {
  if (!checkInDate || !checkOutDate) {
    return {
      ...(checkInDate ? {} : { checkInDate: "Choose a date" }),
      ...(checkOutDate ? {} : { checkOutDate: "Choose a date" }),
    };
  }
  const nights = nightsBetween(checkInDate, checkOutDate);
  if (nights < 1) return { checkOutDate: "Choose a check-out date after the check-in date" };
  if (nights > MAX_STAY_NIGHTS) {
    return { checkOutDate: `A booking is at most ${MAX_STAY_NIGHTS} nights` };
  }
  return {};
}

/** The nights to ask the free counts for, or `null` while the dates make no stay. */
export const stayOf = ({ checkInDate, checkOutDate }: Dates) =>
  Object.keys(dateProblems({ checkInDate, checkOutDate })).length === 0
    ? { from: checkInDate, to: checkOutDate }
    : null;

/** The last date a new booking may start on (EPIC-06/D8). */
export const lastStart = (today: string): string => daysAfter(today, MAX_BOOKING_DAYS_AHEAD);

/** The booking to send, or everything to fix first (EPIC-06/D8). */
export function readBooking(
  draft: BookingDraft,
): { details: CreateBooking; problems?: never } | { details?: never; problems: Problems } {
  const { fullName, phone, checkInDate, checkOutDate, roomTypeId, room, note } = draft;
  const read = createBookingSchema.safeParse({
    fullName,
    surname: surnameOf(draft),
    phone,
    guests: /^\s*\d+\s*$/.test(draft.guests) ? Number(draft.guests) : Number.NaN,
    checkInDate,
    checkOutDate,
    ...(room ? { roomId: room.id } : roomTypeId ? { roomTypeId } : {}),
    ...(note.trim() ? { note } : {}),
  });
  if (read.success) return { details: withoutBlanks(read.data) };
  const problems: Record<string, string> = {};
  for (const { path, message } of read.error.issues) problems[String(path[0])] ??= message;
  // The schema looks at the fields together only once each is right by itself.
  if (!roomTypeId) problems["roomTypeId"] = "Choose a room type";
  return { problems: { ...problems, ...dateProblems(draft) } };
}

/** The same without the keys that are there but `undefined`, which the client's types refuse. */
const withoutBlanks = ({
  roomTypeId,
  roomId,
  note,
  ...rest
}: ReturnType<typeof createBookingSchema.parse>): CreateBooking => ({
  ...rest,
  ...(roomTypeId ? { roomTypeId } : {}),
  ...(roomId ? { roomId } : {}),
  ...(note ? { note } : {}),
});

/** Whether the form says anything other than what is saved. */
export const isBookingChanged = (draft: BookingDraft, saved: BookingWithContact): boolean =>
  JSON.stringify(readBooking(draft)) !== JSON.stringify(readBooking(draftOf(saved)));

/**
 * What a change may touch: everything before check-in, only the guest's
 * details after it, nothing once the booking has ended (EPIC-06/D9).
 */
export const changeable = ({
  status,
}: Pick<BookingWithContact, "status">): "all" | "guest" | null => {
  if (status === "booked") return "all";
  return status === "checked_in" ? "guest" : null;
};

/** The draft as it may be sent: after check-in the stay is the saved one, whatever was typed before. */
export const allowedDraft = (draft: BookingDraft, saved: BookingWithContact): BookingDraft => {
  if (changeable(saved) !== "guest") return draft;
  const { fullName, surname, phone } = draft;
  return { ...draftOf(saved), fullName, surname, phone };
};

// ── The free counts (EPIC-06/D7) ──────────────────────────────────────────

export type TypeAvailability = Availability["types"][number];

/**
 * The counts for changing a booking: the API's count the booking itself, so
 * its own nights are given back to its type. They are a help; the API
 * decides, and does the same when it saves.
 */
export function withoutBooking(
  types: readonly TypeAvailability[],
  { status, roomType, checkInDate, checkOutDate }: BookingWithContact,
): TypeAvailability[] {
  return types.map((type) =>
    status === "booked" && type.roomType.id === roomType.id
      ? {
          ...type,
          nights: type.nights.map(({ date, free }) => ({
            date,
            free:
              checkInDate <= date && date < checkOutDate ? Math.min(free + 1, type.capacity) : free,
          })),
        }
      : type,
  );
}

const fullNights = ({ nights }: TypeAvailability): string[] =>
  nights.filter(({ free }) => free <= 0).map(({ date }) => date);

export const isFull = (type: TypeAvailability): boolean => fullNights(type).length > 0;

/** "Sun 13 Dec", "Sun 13 Dec to Tue 15 Dec, Thu 17 Dec": nights in a row are one. */
export function nightsListText(dates: readonly string[]): string {
  const runs: { from: string; to: string }[] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (last && daysAfter(last.to, 1) === date) last.to = date;
    else runs.push({ from: date, to: date });
  }
  return runs
    .map(({ from, to }) => (from === to ? dateText(from) : `${dateText(from)} to ${dateText(to)}`))
    .join(", ");
}

/** How many of a type are free on every night of the stay, or the nights it is full. */
export function freeText(type: TypeAvailability): string {
  if (type.capacity === 0) return "No rooms in service";
  const full = fullNights(type);
  if (full.length > 0) {
    return `Full on the ${full.length === 1 ? "night" : "nights"} of ${nightsListText(full)}`;
  }
  const free = Math.min(...type.nights.map((night) => night.free));
  return free === 1 ? "1 room free" : `${free} rooms free`;
}

/**
 * The rooms of a type that can be chosen: those free for the whole stay. A
 * full type has none, even if a room has no booking of its own yet, because
 * the bookings for "any" of them need it.
 */
export const roomsToChoose = (type: TypeAvailability | undefined) =>
  type && !isFull(type) ? type.freeRooms : [];

// ── What became of it ──────────────────────────────────────────────────────

export const bookedText = (booking: BookingWithContact): string =>
  `Booked ${booking.guest.fullName}: ${placeText(booking)}, ${stayText(booking)}.`;

// ── Refusals ──────────────────────────────────────────────────────────────

/** The API's own words name the full nights, the booking in the way, or the room's note (EPIC-06/D7). */
export const bookingRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    changedElsewhere: "That room was changed meanwhile, so nothing was saved. Choose a room again.",
    notFound: "That room no longer exists. Choose another.",
  });

/** The booking is not what the form was opened on: changed, checked in or ended since. */
export const isStale = (error: unknown): boolean =>
  isGone(error) || ["checked_in", "not_live"].includes(refusalReason(error) ?? "");

export const changeRefusalOf = (error: unknown): Refusal =>
  isStale(error)
    ? {
        message:
          "Someone else changed this booking first, so yours was not saved. This is how it is now.",
        fields: {},
      }
    : refusalOf(error, { changedElsewhere: "", notFound: "" });

/** The change to send: the whole booking with the version it started from (EPIC-06/D9). */
export const changeOf = (
  details: CreateBooking,
  version: number,
  document: Pick<UpdateBooking, "idDocumentType" | "idNumber"> = {},
): UpdateBooking => ({ ...details, ...document, version });
