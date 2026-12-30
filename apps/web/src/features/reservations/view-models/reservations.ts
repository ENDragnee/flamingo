import type {
  Reservation,
  ReservationListView,
  ReservationStatus,
  TableBoard,
} from "@waldo/api-client";
import type { Badge } from "@waldo/ui/components/badge";
import type { ComponentProps } from "react";

type Tone = ComponentProps<typeof Badge>["tone"];

/** The three views, in the order of their chips (EPIC-05/D11). */
export const VIEWS: readonly { view: ReservationListView; label: string; empty: string }[] = [
  { view: "today", label: "Today", empty: "No reservations today." },
  { view: "upcoming", label: "Coming up", empty: "No reservations after today." },
  { view: "past", label: "Past", empty: "No past reservations." },
];

/** How each status reads, as in v4. */
export const RESERVATION_STATUS: Readonly<
  Record<ReservationStatus, { label: string; tone: Tone }>
> = {
  booked: { label: "Booked", tone: "brand" },
  seated: { label: "Seated", tone: "preparing" },
  completed: { label: "Finished", tone: "ready" },
  cancelled: { label: "Cancelled", tone: "trouble" },
  no_show: { label: "No-show", tone: "trouble" },
};

/**
 * What a booking needs staff to notice, if anything: the guest is late, or
 * its time ended and nobody closed it. A booking is in Past only once its
 * time has ended (EPIC-05/D10, D11), where "late" would say too little.
 */
export function warningOf(
  { status, late }: Pick<Reservation, "status" | "late">,
  view: ReservationListView,
): string | null {
  if (status !== "booked") return null;
  if (view === "past") return "Not closed";
  return late ? "Over 30 min late" : null;
}

/** Each table's waiter, by the table's id; `null` for a table nobody has. */
export type TableWaiters = ReadonlyMap<string, string | null>;

export const waitersOf = ({ sections }: TableBoard): TableWaiters =>
  new Map(
    sections.flatMap(({ tables }) => tables.map(({ id, waiter }) => [id, waiter?.id ?? null])),
  );

/**
 * Whether a waiter's Today starts with this one (EPIC-05/D16): it has no
 * table yet, or its table is theirs or nobody's.
 */
export const isForWaiter = (
  { table }: Pick<Reservation, "table">,
  waiters: TableWaiters,
  staffId: string,
): boolean => {
  const waiterId = table && waiters.get(table.id);
  return !waiterId || waiterId === staffId;
};

/** Reads moments on the venue's clock, whatever the device is set to. */
export function venueClock(timeZone: string) {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const date = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return {
    /** "20:00". */
    time: (moment: string) => time.format(new Date(moment)),
    /** "Wed 30 Dec". */
    date: (moment: string) => date.format(new Date(moment)).replace(",", ""),
  };
}
export type VenueClock = ReturnType<typeof venueClock>;

/** "3 h", "1 h 30 min", "45 min". */
export function lengthText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(" ");
}

export const partyText = (size: number): string => `${size} ${size === 1 ? "guest" : "guests"}`;
