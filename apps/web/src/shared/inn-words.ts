import type { BoardBooking, RoomStatus } from "@waldo/api-client";
import { venueClock } from "./venue-clock";

/** What the inn's screens say of rooms and stays. */

/** A room's status in v4's words and tones. */
export const ROOM_STATUS = {
  ready: { label: "Ready", tone: "ready" },
  occupied: { label: "Occupied", tone: "brand" },
  dirty: { label: "Needs cleaning", tone: "waiting" },
  cleaning: { label: "Cleaning", tone: "preparing" },
  out_of_order: { label: "Out of order", tone: "trouble" },
} as const satisfies Record<RoomStatus, { label: string; tone: string }>;

/** "Sat 12 Dec". Stays are the venue's dates, "YYYY-MM-DD", so they are read as they stand. */
export const { date: dateText } = venueClock("UTC");

/** "Sat 12 Dec to Mon 14 Dec". */
export const stayText = ({
  checkInDate,
  checkOutDate,
}: {
  checkInDate: string;
  checkOutDate: string;
}) => `${dateText(checkInDate)} to ${dateText(checkOutDate)}`;

/** "Room 104", or "Any Deluxe Double" until a room is chosen. */
export const placeText = ({ room, roomType }: Pick<BoardBooking, "room" | "roomType">): string =>
  room ? `Room ${room.number}` : `Any ${roomType.name}`;

/** "1 night", "3 nights". */
export const nightsText = (nights: number): string =>
  `${nights} ${nights === 1 ? "night" : "nights"}`;

/** The date `days` after a "YYYY-MM-DD" one, or "" when that is no date. */
export function daysAfter(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(moved.getTime())) return "";
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** "Sun 13 Dec", "Sun 13 Dec to Tue 15 Dec, Thu 17 Dec": nights in a row are one. `text` words each date. */
export function nightsListText(
  dates: readonly string[],
  text: (date: string) => string = dateText,
): string {
  const runs: { from: string; to: string }[] = [];
  for (const date of dates) {
    const last = runs.at(-1);
    if (last && daysAfter(last.to, 1) === date) last.to = date;
    else runs.push({ from: date, to: date });
  }
  return runs
    .map(({ from, to }) => (from === to ? text(from) : `${text(from)} to ${text(to)}`))
    .join(", ");
}
