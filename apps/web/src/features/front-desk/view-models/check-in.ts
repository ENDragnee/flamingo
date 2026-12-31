import {
  ApiError,
  type BookingWithContact,
  type CheckIn,
  type IdDocumentType,
  type RoomBoard,
  type RoomStatus,
} from "@waldo/api-client";
import { isUnanswered, refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { dateText, daysAfter, nightsListText } from "@/shared/inn-words";
import { ID_DOCUMENT } from "./bookings";
import type { Problems } from "./booking-form";

/** The guest's ID as typed (EPIC-06/D11). */
export interface IdDraft {
  idDocumentType: NonNullable<IdDocumentType> | "";
  idNumber: string;
}

export const NO_ID: IdDraft = { idDocumentType: "", idNumber: "" };

export const idDraftFrom = ({
  idDocumentType,
  idNumber,
}: Pick<BookingWithContact["guest"], "idDocumentType" | "idNumber">): IdDraft => ({
  idDocumentType: idDocumentType ?? "",
  idNumber: idNumber ?? "",
});

export const idDraftOf = ({ guest }: BookingWithContact): IdDraft => idDraftFrom(guest);

export const ID_DOCUMENTS = Object.entries(ID_DOCUMENT) as readonly [
  NonNullable<IdDocumentType>,
  string,
][];

/** The longest number the API takes. */
export const ID_NUMBER_MAX = 50;

type IdDocument = Pick<CheckIn, "idDocumentType" | "idNumber">;

/** The ID to send, or what to fix first (spec "Check in without an ID"). */
export function readId({
  idDocumentType,
  idNumber,
}: IdDraft): { document: IdDocument; problems?: never } | { document?: never; problems: Problems } {
  const number = idNumber.trim();
  if (idDocumentType && number) return { document: { idDocumentType, idNumber: number } };
  return {
    problems: {
      ...(idDocumentType ? {} : { idDocumentType: "Choose the ID document" }),
      ...(number ? {} : { idNumber: "Enter the ID number" }),
    },
  };
}

/** A room a guest may be checked in to, once it is ready. */
export interface StayRoom {
  id: string;
  number: string;
  status: RoomStatus;
  /** The one the booking was made for. */
  booked?: boolean;
}

/**
 * Whether a stay can be checked in to now (EPIC-06/D3), by the API's dates:
 * before the check-out time the night in progress is yesterday's.
 */
export const startsNow = (
  { checkInDate, checkOutDate }: Pick<BookingWithContact, "checkInDate" | "checkOutDate">,
  { today, currentNight }: Pick<RoomBoard, "today" | "currentNight">,
): boolean => checkInDate !== "" && checkInDate <= today && currentNight < checkOutDate;

/** What became of a check-in: who is in, and where. */
export const checkedInText = ({ guest, room }: BookingWithContact): string =>
  `Checked ${guest.fullName} in${room ? ` to room ${room.number}` : ""}.`;

/** Why the check-in that follows a booking was refused, in the API's words. */
export function checkInRefusalText(error: unknown): string {
  if (isUnanswered(error)) return "No answer came, so the check-in may not have gone through.";
  const { message, fields } = refusalOf(error, {
    changedElsewhere: "Someone else changed the booking meanwhile.",
    notFound: "The booking no longer exists.",
  });
  return Object.values(fields)[0] ?? message;
}

// ── Check-in of a saved booking ───────────────────────────────────────────

type Dates = Pick<BookingWithContact, "checkInDate" | "checkOutDate">;

/** The nights `[from, to)`. */
export function nightsFrom(from: string, to: string): string[] {
  const nights: string[] = [];
  for (let night = from; night < to; night = daysAfter(night, 1)) nights.push(night);
  return nights;
}

const nightsNotCharged = (from: string, to: string): string => {
  const nights = nightsFrom(from, to);
  return nights.length === 1
    ? `The night of ${nightsListText(nights)} is not charged.`
    : `The nights of ${nightsListText(nights)} are not charged.`;
};

/** What staff should know before a late guest is checked in: the stay moves (spec "Late arrival"). */
export function lateArrivalText(
  stay: Dates,
  board: Pick<RoomBoard, "today" | "currentNight">,
): string | null {
  const { currentNight } = board;
  if (!startsNow(stay, board) || currentNight <= stay.checkInDate) return null;
  return `The guest was booked from ${dateText(stay.checkInDate)}. The stay will start on ${dateText(currentNight)} instead. ${nightsNotCharged(stay.checkInDate, currentNight)}`;
}

/** The same once it is done, by the dates that the API answered. */
export const startedLateText = (before: Dates, now: Dates): string | null =>
  now.checkInDate > before.checkInDate
    ? `The stay starts on ${dateText(now.checkInDate)}. ${nightsNotCharged(before.checkInDate, now.checkInDate)}`
    : null;

const WAITS_FOR: Readonly<Record<Exclude<RoomStatus, "ready">, string>> = {
  occupied: "still has a guest in it",
  dirty: "needs cleaning",
  cleaning: "is being cleaned",
  out_of_order: "is out of order",
};

/** "Room 105 needs cleaning.", "Room 104 is out of order: Plumbing." */
const waitText = (
  number: string,
  status: Exclude<RoomStatus, "ready">,
  note?: string | null,
): string => `Room ${number} ${WAITS_FOR[status]}${note ? `: ${note}` : ""}.`;

interface RoomNotice {
  title: string;
  text: string;
}

/**
 * Why the guest can't have the room that is wanted yet, or any room, and what
 * can be done; `null` while there is nothing to say. The API's list leaves
 * rooms that are out of order out, so the board says that of the wanted one.
 */
export function roomNoticeOf({
  wanted,
  rooms,
  board,
  typeName,
}: {
  /** The room staff chose, or else the booked one. */
  wanted: { id: string; number: string } | null;
  rooms: readonly StayRoom[];
  board: Pick<RoomBoard, "rooms">;
  typeName: string;
}): RoomNotice | null {
  const anyReady = rooms.some(({ status }) => status === "ready");
  if (!wanted) {
    if (anyReady) return null;
    return rooms.length > 0
      ? {
          title: "Room is not ready.",
          text: `No ${typeName} is ready yet. A room can be chosen here as soon as it is.`,
        }
      : noneFree(typeName);
  }

  const listed = rooms.find(({ id }) => id === wanted.id);
  if (listed?.status === "ready") return null;
  const next = anyReady
    ? "Choose another ready room, or wait for this one."
    : "No other room is ready. A room can be chosen here as soon as it is.";
  if (listed) {
    return {
      title: "Room is not ready.",
      text: `${waitText(wanted.number, listed.status)} ${next}`,
    };
  }
  const onBoard = board.rooms.find(({ id }) => id === wanted.id);
  if (onBoard?.status === "out_of_order") {
    return {
      title: "Room is not ready.",
      text: `${waitText(wanted.number, onBoard.status, onBoard.outOfOrderNote)} ${next}`,
    };
  }
  if (rooms.length === 0) return noneFree(typeName);
  return {
    title: `Room ${wanted.number} is not free for this stay.`,
    text: anyReady
      ? "Choose another ready room."
      : "No other room is ready. A room can be chosen here as soon as it is.",
  };
}

const noneFree = (typeName: string): RoomNotice => ({
  title: "No room is free.",
  text: `Every ${typeName} is booked or out of order on a night of this stay. Change the booking's dates or room type first.`,
});

/** Why the rooms can't be shown. */
export const checkInRoomsErrorText = (error: unknown): string =>
  isUnanswered(error)
    ? "Couldn't read the rooms. Close this and open it again."
    : checkInRefusalText(error);

/** Why there is nobody left to check in, when someone else was first; `null` for any other refusal. */
export function lateCheckInText(error: unknown): string | null {
  switch (refusalReason(error)) {
    case "checked_in":
      return "Someone else has checked the guest in first, so yours was not saved. This is how the booking is now.";
    case "not_live":
      return "Someone else has closed this booking, so nobody was checked in. This is how it is now.";
    default:
      return null;
  }
}

interface Clash {
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
}

/** What `room_not_ready` and `room_booked` say of the room (EPIC-06/D11, D14). */
export interface RoomRefusal {
  status?: RoomStatus;
  note?: string;
  clash?: Clash;
}

export const roomRefusalOf = (error: unknown): RoomRefusal =>
  (error instanceof ApiError ? (error.details ?? {}) : {}) as RoomRefusal;

/** "Room 104 is booked for Sara from Thu 31 Dec to Sat 2 Jan.", from `room_booked`'s details. */
export const clashText = (number: string, { clash }: RoomRefusal): string =>
  `Room ${number} is booked${clash ? ` for ${clash.guestName} from ${dateText(clash.checkInDate)} to ${dateText(clash.checkOutDate)}` : " on a night of this stay"}.`;

/** "Room 104 needs cleaning. ", from `room_not_ready`'s details; "" when they don't say. */
export const notReadyText = (number: string, { status, note }: RoomRefusal): string =>
  status && status !== "ready" ? `${waitText(number, status, note)} ` : "";

/** Why a saved booking's check-in was refused; one about the room is under `readyRoom`. */
export function checkInRefusalOf(
  error: unknown,
  {
    booking,
    room,
    readyNow,
  }: {
    booking: Dates;
    /** The room it was sent for. */
    room: { number: string };
    /** It has become ready since. */
    readyNow: boolean;
  },
): Refusal {
  const refusal = refusalOf(error, {
    changedElsewhere:
      "Someone else changed this booking meanwhile, so nobody was checked in. This is how it is now: look at it again, then check in.",
    notFound: "This booking is no longer there.",
  });
  const aboutRoom = (text: string): Refusal => ({ message: text, fields: { readyRoom: text } });
  const details = roomRefusalOf(error);
  switch (refusalReason(error)) {
    case "room_not_ready": {
      if (readyNow) {
        return aboutRoom(
          `Room ${room.number} was not ready a moment ago, but it is now. Check in again.`,
        );
      }
      return aboutRoom(
        `${refusal.message}. ${notReadyText(room.number, details)}Choose another ready room, or wait for this one.`,
      );
    }
    case "room_booked":
      return aboutRoom(`${clashText(room.number, details)} Choose another ready room.`);
    case "not_arrived":
      return {
        ...refusal,
        message: `${refusal.message}. The guest can be checked in from ${dateText(booking.checkInDate)}.`,
      };
    case "stay_over":
      return {
        ...refusal,
        message:
          "The stay has passed, so the guest can't be checked in. Close this and use “Cancel or no-show”.",
      };
    default: {
      const { roomId, ...fields } = refusal.fields;
      return roomId ? { ...refusal, fields: { ...fields, readyRoom: roomId } } : refusal;
    }
  }
}
