/** What the Reservations list and the table board both say of a booking. */

/** A booked guest more than 30 minutes past the start (EPIC-05/D10). The server decides who is. */
export const LATE_TEXT = "Over 30 min late";

/** "1 guest", "6 guests". */
export const partyText = (size: number): string => `${size} ${size === 1 ? "guest" : "guests"}`;
