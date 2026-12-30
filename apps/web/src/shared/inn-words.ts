import type { RoomStatus } from "@waldo/api-client";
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
