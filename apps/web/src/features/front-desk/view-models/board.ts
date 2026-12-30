import type { BoardRoom, RoomBoard, RoomStatus } from "@waldo/api-client";
import { dateText } from "@/shared/inn-words";

export type RoomFilter =
  | "all"
  | "in_house"
  | "arrivals"
  | "due_out"
  | "needs_cleaning"
  | "out_of_order"
  | "vacant_ready";

interface FilterOption {
  value: RoomFilter;
  label: string;
  /** The API's count: a booking with no room yet counts as an arrival, but has no tile. */
  count: (board: RoomBoard) => number;
  holds: (room: BoardRoom) => boolean;
}

/** The board's chips, in v4's order (EPIC-06/D21). Each shows only its rooms. */
export const FILTERS: readonly FilterOption[] = [
  { value: "all", label: "All rooms", count: ({ rooms }) => rooms.length, holds: () => true },
  {
    value: "in_house",
    label: "In house",
    count: ({ counts }) => counts.inHouse,
    holds: ({ stay }) => stay !== null,
  },
  {
    value: "arrivals",
    label: "Arrivals",
    count: ({ counts }) => counts.arrivals,
    holds: ({ arrival }) => arrival !== null,
  },
  {
    value: "due_out",
    label: "Due out",
    count: ({ counts }) => counts.dueOut,
    holds: ({ stay }) => stay?.dueOut === true,
  },
  {
    value: "needs_cleaning",
    label: "Needs cleaning",
    count: ({ counts }) => counts.needsCleaning,
    holds: ({ status }) => status === "dirty" || status === "cleaning",
  },
  {
    value: "out_of_order",
    label: "Out of order",
    count: ({ counts }) => counts.outOfOrder,
    holds: ({ status }) => status === "out_of_order",
  },
  {
    value: "vacant_ready",
    label: "Vacant and ready",
    count: ({ counts }) => counts.vacantReady,
    holds: ({ status }) => status === "ready",
  },
];

/**
 * Each status's colour on a tile's edge and in the legend, and its badge.
 * Occupied has front desk's teal, as in v4, so it can't be taken for Cleaning.
 */
export const STATUS_CLASSES: Readonly<Record<RoomStatus, { edge: string; badge: string }>> = {
  ready: { edge: "border-l-ready", badge: "bg-ready-soft text-ready" },
  occupied: {
    edge: "border-l-role-front-desk",
    badge: "bg-role-front-desk-soft text-role-front-desk",
  },
  dirty: { edge: "border-l-waiting", badge: "bg-waiting-soft text-waiting" },
  cleaning: { edge: "border-l-preparing", badge: "bg-preparing-soft text-preparing" },
  out_of_order: {
    edge: "border-l-destructive",
    badge: "bg-destructive-soft text-destructive",
  },
};

/** The booking a tile opens: the guest in the room, or else the one arriving. */
export const bookingInRoom = ({ stay, arrival }: Pick<BoardRoom, "stay" | "arrival">) =>
  stay?.bookingId ?? arrival?.bookingId ?? null;

type OverbookedNights = RoomBoard["overbooked"][number]["nights"];

const nextDate = (date: string): string => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
};

/**
 * How many rooms short a type is and when, one text for each run of nights
 * that is short by the same number: "1 room short on the night of Fri 1 Jan",
 * "2 rooms short on the nights of Fri 1 Jan to Sun 3 Jan".
 */
export function shortTexts(nights: OverbookedNights): string[] {
  const runs: { from: string; to: string; over: number }[] = [];
  for (const { date, over } of nights) {
    const last = runs.at(-1);
    if (last && last.over === over && nextDate(last.to) === date) last.to = date;
    else runs.push({ from: date, to: date, over });
  }
  return runs.map(({ from, to, over }) => {
    const rooms = over === 1 ? "1 room short" : `${over} rooms short`;
    return from === to
      ? `${rooms} on the night of ${dateText(from)}`
      : `${rooms} on the nights of ${dateText(from)} to ${dateText(to)}`;
  });
}
