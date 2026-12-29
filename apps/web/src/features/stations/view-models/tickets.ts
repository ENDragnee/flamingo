import type { Ticket } from "@waldo/api-client";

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
