import type { Ticket } from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";
import { lineName } from "@/shared/serves";

/** What the station does with a ticket. Served by its waiter is not done here. */
export type TicketAction = "ready" | "serve";

/**
 * True once a ticket has waited longer than the venue allows (EPIC-03/D6,
 * `VenueSettings.lateTicketMinutes`). Worked out here, never stored, so a
 * ticket turns late on an open screen without a refetch.
 */
export const isLate = (
  { approvedAt }: Pick<Ticket, "approvedAt">,
  now: number,
  lateTicketMinutes: number,
): boolean => now - Date.parse(approvedAt) > lateTicketMinutes * 60_000;

/** Counter serve is for a bar ticket on the person's own tab (EPIC-03/D6); the API checks it too. */
export const canServe = (
  { station, bill, owner }: Pick<Ticket, "station" | "bill" | "owner">,
  staffId: string,
): boolean => station === "bar" && bill.kind === "tab" && owner.id === staffId;

/** "2× Tibs · 1× Kitfo, Half". */
export const itemsText = ({ items }: Pick<Ticket, "items">): string =>
  items.map((line) => `${line.quantity}× ${lineName(line)}`).join(" · ");

/** What to say after an action went through. */
export const doneText = ({ label }: Pick<Ticket, "label">, action: TicketAction): string =>
  action === "ready" ? `${label} is ready for pickup.` : `${label} is served.`;

export const ticketRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This ticket was already handled.",
    notFound: "This ticket is no longer here.",
  });
