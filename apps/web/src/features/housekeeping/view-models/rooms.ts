import {
  ApiError,
  type ChangeRoomStatus,
  type HousekeepingBoard,
  type HousekeepingRoom,
  type RoomStatus,
} from "@waldo/api-client";
import { isGone, refusalOf, refusalReason, type Refusal } from "@/shared/api-refusal";
import { waitedFor } from "@/shared/waited";

/** What a room is moved on to, with the note out of order needs. */
export type RoomStep = Omit<ChangeRoomStatus, "version">;

/** The one-tap step a group's rooms wait for. */
export interface NextStep {
  to: "cleaning" | "ready" | "dirty";
  label: string;
  pending: string;
}

interface Group {
  title: string;
  empty: string;
  next: NextStep | null;
  /** Whether "Report a problem" can take its rooms out of order (EPIC-06/D20). */
  reportable: boolean;
}

export const GROUPS: Record<RoomStatus, Group> = {
  dirty: {
    title: "Needs cleaning",
    empty: "Nothing to clean right now.",
    next: { to: "cleaning", label: "Start cleaning", pending: "Starting…" },
    reportable: true,
  },
  cleaning: {
    title: "Cleaning",
    empty: "No room is being cleaned.",
    next: { to: "ready", label: "Room is clean", pending: "Saving…" },
    reportable: true,
  },
  ready: {
    title: "Clean and ready",
    empty: "No room is ready.",
    next: null,
    reportable: true,
  },
  out_of_order: {
    title: "Out of order",
    empty: "All rooms are in service.",
    next: { to: "dirty", label: "Fixed, back in service", pending: "Saving…" },
    reportable: false,
  },
  occupied: { title: "Occupied", empty: "No room is occupied.", next: null, reportable: false },
};

/** "2 Deluxe Double arrivals waiting for a room". */
export const waitingText = ({ roomType, count }: HousekeepingBoard["waiting"][number]): string =>
  `${count} ${roomType.name} ${count === 1 ? "arrival" : "arrivals"} waiting for a room`;

const CHANGED_BY: Record<RoomStatus, string> = {
  dirty: "Changed by",
  cleaning: "Started by",
  ready: "Cleaned by",
  out_of_order: "Reported by",
  occupied: "Changed by",
};

const DAY = 24 * 60 * 60_000;

/** "Cleaned by Hana, 5 min ago"; in days once it is that long. `null` for a room never changed. */
export function lastChangeText(
  { status, lastChange }: Pick<HousekeepingRoom, "status" | "lastChange">,
  now: number,
): string | null {
  if (!lastChange) return null;
  const days = Math.floor((now - Date.parse(lastChange.at)) / DAY);
  const ago =
    days < 1 ? waitedFor(lastChange.at, now) : `${days} ${days === 1 ? "day" : "days"} ago`;
  return `${CHANGED_BY[status]} ${lastChange.by}, ${ago}`;
}

/** What to say after a step went through. */
export function doneText(number: string, to: RoomStep["to"]): string {
  switch (to) {
    case "cleaning":
      return `Room ${number}: cleaning started.`;
    case "ready":
      return `Room ${number} is clean and ready.`;
    case "out_of_order":
      return `Room ${number} is out of order.`;
    case "dirty":
      return `Room ${number} is back in service and needs cleaning.`;
  }
}

/** The room is no longer as the screen showed it, so its card may be about to leave its group. */
export const hasMovedOn = (error: unknown): boolean =>
  isGone(error) || (error instanceof ApiError && error.code === "conflict");

export const occupiedText = (number: string) =>
  `Room ${number} is occupied now, so it can't be taken out of order.`;
export const goneText = (number: string) => `Room ${number} is no longer in use.`;

/** Why a step was refused (EPIC-06/D20). */
export function stepRefusalOf(error: unknown, number: string): Refusal {
  const refusal = refusalOf(error, {
    changedElsewhere: `Room ${number} was changed meanwhile, so nothing was done. The list shows it as it is now.`,
    notFound: goneText(number),
  });
  switch (refusalReason(error)) {
    case "room_occupied":
      return { ...refusal, message: occupiedText(number) };
    case "not_allowed_now":
      return {
        ...refusal,
        message: `That is not the next step for room ${number}. The list shows it as it is now.`,
      };
    default:
      return refusal;
  }
}
