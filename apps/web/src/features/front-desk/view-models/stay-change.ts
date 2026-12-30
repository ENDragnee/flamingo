import type {
  Availability,
  BookingWithContact,
  ChangeDeparture,
  MoveRoom,
  RoomBoard,
} from "@waldo/api-client";
import { MAX_STAY_NIGHTS, nightsBetween } from "@waldo/contracts";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { dateText } from "@/shared/inn-words";
import { daysAfter, isFull, nightsListText, type Problems } from "./booking-form";
import { clashText, nightsFrom, notReadyText, roomRefusalOf, type RoomRefusal } from "./check-in";

/** A checked-in guest's new departure, another room, or both (EPIC-06/D14, D15). */

/** A room the guest could move to. */
export interface OtherRoom {
  id: string;
  number: string;
  roomType: { id: string; name: string };
}

/** The change as typed. */
export interface StayDraft {
  checkOutDate: string;
  /** `null` while the guest stays in their room. */
  room: OtherRoom | null;
  /** Asked only for a room of another type than the booked one. */
  rate: "keep" | "new" | null;
  reason: string;
}

export const stayDraftOf = ({ checkOutDate }: Pick<BookingWithContact, "checkOutDate">) =>
  ({ checkOutDate, room: null, rate: null, reason: "" }) satisfies StayDraft;

type Day = Pick<RoomBoard, "currentNight">;
type Stay = Pick<BookingWithContact, "checkInDate" | "checkOutDate" | "room" | "roomType">;

/** The first night still to come: the night in progress, or the stay's first. */
const remainingFrom = ({ checkInDate }: Pick<Stay, "checkInDate">, { currentNight }: Day) =>
  checkInDate > currentNight ? checkInDate : currentNight;

/** The first date the guest can leave on. */
export const firstDeparture = (stay: Pick<Stay, "checkInDate">, day: Day): string =>
  daysAfter(remainingFrom(stay, day), 1);

export const lastDeparture = ({ checkInDate }: Pick<Stay, "checkInDate">): string =>
  daysAfter(checkInDate, MAX_STAY_NIGHTS);

/** The nights a room must be free for, or `null` while there are none. */
export function remainingNights(
  stay: Pick<Stay, "checkInDate">,
  checkOutDate: string,
  day: Day,
): { from: string; to: string } | null {
  const from = remainingFrom(stay, day);
  return checkOutDate > from && checkOutDate <= lastDeparture(stay)
    ? { from, to: checkOutDate }
    : null;
}

/**
 * The ready rooms free for the rest of the stay. A full type has none, even
 * if one of its rooms has no booking of its own yet, because the bookings for
 * "any" of them need it. The guest's own type already counts this stay.
 */
export const readyRooms = (
  types: Availability["types"],
  own: { roomId: string | undefined; typeId: string | undefined },
): OtherRoom[] =>
  types
    .filter((type) => type.roomType.id === own.typeId || !isFull(type))
    .flatMap(({ roomType, freeRooms }) =>
      freeRooms
        .filter(({ id, status }) => status === "ready" && id !== own.roomId)
        .map(({ id, number }) => ({ id, number, roomType })),
    );

/** Whether staff have to say which rate the later nights take (EPIC-06/D15). */
export const asksRate = (room: OtherRoom | null, { roomType }: Pick<Stay, "roomType">): boolean =>
  room !== null && room.roomType.id !== roomType.id;

export type StayChange =
  | { kind: "departure"; body: ChangeDeparture }
  | { kind: "move"; body: MoveRoom };

/** What to send, `null` when nothing is different, or what to fix first. */
export function readStayChange(
  draft: StayDraft,
  booking: Stay & Pick<BookingWithContact, "version">,
  day: Day,
): { change: StayChange | null; problems?: never } | { change?: never; problems: Problems } {
  const { checkOutDate, room, rate } = draft;
  const { version } = booking;
  const moves = room !== null && room.id !== booking.room?.id;
  const later = checkOutDate !== booking.checkOutDate;
  const problems: Problems = {
    ...(later && dateProblem(checkOutDate, booking, day)),
    ...(moves && asksRate(room, booking) && !rate && { rate: "Choose the rate" }),
  };
  if (Object.keys(problems).length > 0) return { problems };
  if (!moves)
    return { change: later ? { kind: "departure", body: { checkOutDate, version } } : null };
  const reason = draft.reason.trim();
  return {
    change: {
      kind: "move",
      body: {
        roomId: room.id,
        rate: asksRate(room, booking) && rate ? rate : "keep",
        ...(reason && { reason }),
        ...(later && { checkOutDate }),
        version,
      },
    },
  };
}

function dateProblem(checkOutDate: string, stay: Stay, day: Day): Problems {
  if (!checkOutDate) return { checkOutDate: "Choose a date" };
  if (checkOutDate < firstDeparture(stay, day)) {
    return { checkOutDate: `Choose a date after ${dateText(remainingFrom(stay, day))}` };
  }
  return nightsBetween(stay.checkInDate, checkOutDate) > MAX_STAY_NIGHTS
    ? { checkOutDate: `A stay is at most ${MAX_STAY_NIGHTS} nights` }
    : {};
}

/** An overdue guest who stays on is charged the nights begun since at once (EPIC-06/D14). */
export function chargedNowText(checkOutDate: string, stay: Stay, { currentNight }: Day) {
  if (stay.checkOutDate > currentNight || checkOutDate <= currentNight) return null;
  const nights = nightsFrom(stay.checkOutDate, daysAfter(currentNight, 1));
  return `The ${nights.length === 1 ? "night" : "nights"} of ${nightsListText(nights)} will be charged at once.`;
}

/** What became of it, by the API's answer. */
export function stayChangedText(before: BookingWithContact, now: BookingWithContact): string {
  const { fullName } = now.guest;
  const until = `until ${dateText(now.checkOutDate)}`;
  if (!now.room || now.room.id === before.room?.id) return `${fullName} now stays ${until}.`;
  return [
    `Moved ${fullName} to room ${now.room.number}${now.checkOutDate === before.checkOutDate ? "" : `, ${until}`}.`,
    before.room && `Room ${before.room.number} needs cleaning.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Whether the booking is by now as `change` asked: it went through although no answer came. */
export const isSaved = (
  { body, ...change }: StayChange,
  now: Pick<BookingWithContact, "version" | "room" | "checkOutDate">,
): boolean =>
  now.version !== body.version &&
  (body.checkOutDate === undefined || body.checkOutDate === now.checkOutDate) &&
  (change.kind === "departure" || (body as MoveRoom).roomId === now.room?.id);

/** Why there is no stay to change any more; `null` for any other refusal. */
export const stayOverText = (error: unknown): string | null =>
  ["not_live", "not_checked_in"].includes(refusalReason(error) ?? "")
    ? "The guest is no longer checked in, so nothing was changed. This is how the booking is now."
    : null;

/** Why it was refused, and the rooms the API offers instead (spec "Room booked after the stay"). */
export function stayRefusalOf(
  error: unknown,
  {
    room,
    typeName,
  }: {
    /** The room it was sent for: the guest's own, or the one to move to. */
    room: { number: string } | null;
    /** That room's type. */
    typeName: string;
  },
): Refusal & { offers: readonly OtherRoom[] | null } {
  const refusal = refusalOf(error, {
    changedElsewhere:
      "Someone else changed this booking meanwhile, so yours was not saved. This is how it is now: look at it again, then save.",
    notFound: "This booking is no longer there.",
  });
  const details: RoomRefusal & { moveTo?: OtherRoom[]; nights?: string[] } = roomRefusalOf(error);
  const { moveTo, nights } = details;
  const number = room?.number ?? "";
  const aboutRoom = (text: string, offers: readonly OtherRoom[] | null = null) => ({
    message: text,
    fields: { roomId: text },
    offers,
  });
  switch (refusalReason(error)) {
    case "room_booked":
      // With `moveTo` the guest's own room is taken; without, the one to move to.
      if (!moveTo) return aboutRoom(`${clashText(number, details)} Choose another room.`);
      return aboutRoom(
        `${clashText(number, details)} ${
          moveTo.length > 0
            ? "The guest can stay longer in another room."
            : "No other room is ready for the longer stay. Choose an earlier check-out."
        }`,
        moveTo,
      );
    case "no_room_free":
      return aboutRoom(
        `Every ${typeName} is booked${nights?.length ? ` on ${nightsListText(nights)}` : " on a night of this stay"}. Choose an earlier check-out, or a room of another type.`,
      );
    case "room_not_ready":
      return aboutRoom(`${refusal.message}. ${notReadyText(number, details)}Choose another room.`);
    default:
      return { ...refusal, offers: null };
  }
}
