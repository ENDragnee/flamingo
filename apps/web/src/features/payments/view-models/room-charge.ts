import { ApiError, type ChargeableRoom, type RoomCharge } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { readTip, TIP_PROBLEM, type PaymentProblems, type TypedPayment } from "./payments";

export const NO_ROOMS = "No room has a checked-in guest now, so there is none to charge.";
export const ROOMS_UNREAD = "Couldn't load the rooms. Close this and try again.";
export const SWITCHED_OFF =
  "Charge to room is switched off now. Choose another way for the guest to pay.";

/** The room that was picked, while it can still be charged. */
export const pickedRoom = (
  rooms: readonly ChargeableRoom[] | undefined,
  roomId: string,
): ChargeableRoom | undefined => rooms?.find((room) => room.roomId === roomId);

/** The charge as typed, or what is missing from it. The API checks the surname (EPIC-06/D19). */
export function readRoomCharge(
  {
    roomId,
    surname: typedSurname,
    tip: typedTip,
  }: Pick<TypedPayment, "roomId" | "surname" | "tip">,
  rooms: readonly ChargeableRoom[] | undefined,
): { room: ChargeableRoom; body: RoomCharge } | { problems: PaymentProblems } {
  const room = pickedRoom(rooms, roomId);
  const surname = typedSurname.trim();
  const tip = readTip(typedTip);
  if (!room || !surname || tip === null) {
    return {
      problems: {
        ...(room ? {} : { roomId: "Choose a room" }),
        ...(surname ? {} : { surname: "Enter the guest's surname" }),
        ...(tip === null ? { tip: TIP_PROBLEM } : {}),
      },
    };
  }
  return { room, body: { roomId: room.roomId, surname, ...(tip > 0 ? { tip } : {}) } };
}

/** A charge to a room as it is sent. The part's amount and the room's number are for what is said after. */
export interface SentRoomCharge {
  partId: string;
  amountDue: number;
  roomNumber: string;
  body: RoomCharge;
}

/** What to say once the room was charged. */
export function roomChargedText({ amountDue, roomNumber, body }: SentRoomCharge): string {
  const tip = body.tip ?? 0;
  const charged = `${etb(santim(amountDue + tip))} charged to room ${roomNumber}`;
  return tip > 0 ? `${charged}, with a ${etb(santim(tip))} tip.` : `${charged}.`;
}

/**
 * The inn was switched off, or their role lost the permission. The API names
 * no reason for either, and does when it is somebody else's bill.
 */
export const isSwitchedOff = (error: unknown): boolean =>
  error instanceof ApiError && error.code === "forbidden" && !error.details;

/** The rooms on the screen are out of date: the one picked has no guest, or is gone. */
export const roomsChanged = (error: unknown): boolean =>
  refusalReason(error) === "room_not_occupied" ||
  (error instanceof ApiError && error.code === "not_found");

/** "for 15 minutes", from the seconds the API sends. */
function waitText(details: unknown): string {
  const seconds =
    typeof details === "object" && details !== null && "retryAfter" in details
      ? details.retryAfter
      : null;
  if (typeof seconds !== "number") return "for now";
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `for ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

/** Why the room was not charged. What the bill refuses reads as for any other payment. */
export function roomChargeRefusalOf(error: unknown): Refusal {
  if (isSwitchedOff(error)) return { message: SWITCHED_OFF, fields: {} };
  const atRoom = (message: string): Refusal => ({ message, fields: { roomId: message } });
  if (error instanceof ApiError && error.code === "rate_limited") {
    return atRoom(
      `Too many wrong surnames. This room can't be charged ${waitText(error.details)}.`,
    );
  }
  if (refusalReason(error) === "room_not_occupied") {
    return atRoom("No guest is checked in to that room any more. Choose another room.");
  }
  return refusalOf(error, {
    changedElsewhere: "This was already paid.",
    notFound: "The bill or the room changed meanwhile. Check both, then try again.",
  });
}
