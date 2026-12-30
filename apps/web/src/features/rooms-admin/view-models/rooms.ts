import { ApiError, type CreateRoom, type Room, type RoomStatus } from "@waldo/api-client";
import { bookingClashSchema, type BookingClash } from "@waldo/contracts";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { venueClock } from "@/shared/venue-clock";
import type { Problems } from "./room-types";

/** A room as typed. */
export interface RoomDraft {
  number: string;
  floor: string;
  roomTypeId: string;
}

export const EMPTY_ROOM: RoomDraft = { number: "", floor: "", roomTypeId: "" };

export const roomDraft = ({ number, floor, roomType }: Room): RoomDraft => ({
  number,
  floor: String(floor),
  roomTypeId: roomType.id,
});

/** The room to send, or what to fix first (EPIC-06/D5). */
export function readRoom(
  draft: RoomDraft,
): { details: CreateRoom; problems?: never } | { details?: never; problems: Problems } {
  const number = draft.number.trim();
  const { roomTypeId } = draft;
  const typed = draft.floor.trim();
  const floorFits = /^\d{1,2}$/.test(typed);
  const problems: Problems = {
    ...(number ? {} : { number: "Enter a room number, like 106" }),
    ...(floorFits ? {} : { floor: "Enter a floor from 0 to 99" }),
    ...(roomTypeId ? {} : { roomTypeId: "Choose a room type" }),
  };
  return Object.keys(problems).length > 0
    ? { problems }
    : { details: { number, floor: Number(typed), roomTypeId } };
}

/** Whether the form says anything other than what is saved. */
export const isRoomChanged = (draft: RoomDraft, saved: Room): boolean =>
  JSON.stringify(readRoom(draft)) !== JSON.stringify(readRoom(roomDraft(saved)));

/** A room's status in v4's words and tones. */
export const ROOM_STATUS = {
  ready: { label: "Ready", tone: "ready" },
  occupied: { label: "Occupied", tone: "brand" },
  dirty: { label: "Needs cleaning", tone: "waiting" },
  cleaning: { label: "Cleaning", tone: "preparing" },
  out_of_order: { label: "Out of order", tone: "trouble" },
} as const satisfies Record<RoomStatus, { label: string; tone: string }>;

/** Stays are the venue's dates, "YYYY-MM-DD", so they are read as they stand. */
const { date: dateText } = venueClock("UTC");

/** "Sat 12 Dec to Mon 14 Dec". */
export const stayText = ({
  checkInDate,
  checkOutDate,
}: Pick<BookingClash, "checkInDate" | "checkOutDate">) =>
  `${dateText(checkInDate)} to ${dateText(checkOutDate)}`;

/** Why a room was not saved or removed, with the bookings that hold it. */
export interface RoomRefusal extends Refusal {
  bookings: readonly BookingClash[];
}

/** One value of the error's `details`, whatever it is. */
const detail = (error: unknown, key: string): unknown =>
  error instanceof ApiError && typeof error.details === "object" && error.details !== null
    ? (error.details as Record<string, unknown>)[key]
    : undefined;

export const addRoomRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    changedElsewhere: "Someone else changed the rooms meanwhile. Reload the page.",
    notFound: "This room type no longer exists. Reload the page.",
  });

/**
 * The refusal of a change to `room`, or of its removal. A type change and a
 * removal both take the room from its type, so they are refused for the same
 * two reasons (EPIC-06/D5).
 */
export function roomRefusalOf(error: unknown, room: Room, action: "save" | "remove"): RoomRefusal {
  const refusal = refusalOf(error, {
    changedElsewhere:
      action === "save"
        ? "Someone else changed this room meanwhile, so yours was not saved. This is how it is now."
        : "Someone else changed this room meanwhile, so it was not removed. This is how it is now.",
    notFound: "This room no longer exists.",
  });
  const notDone =
    action === "save" ? "Not saved: the type can't change" : `Room ${room.number} can't be removed`;
  const reason = refusalReason(error);
  if (reason === "room_has_booking") {
    const { data } = bookingClashSchema.array().safeParse(detail(error, "bookings"));
    return {
      ...refusal,
      message: `${notDone} while ${action === "save" ? "the room" : "it"} is booked.`,
      bookings: data ?? [],
    };
  }
  const night = detail(error, "night");
  if (reason === "type_full" && typeof night === "string") {
    const { name } = room.roomType;
    return {
      ...refusal,
      message: `${notDone}, because ${name} would not have enough rooms for its bookings. The first night short is ${dateText(night)}.`,
      bookings: [],
    };
  }
  return { ...refusal, bookings: [] };
}
