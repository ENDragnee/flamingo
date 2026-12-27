import { shortDate, type LocalDate } from "./dates";

/**
 * The texts the inn writes on folio lines and notifications (EPIC-06/D12,
 * D20), so every path that posts a night writes the same words.
 */

/** "Night of 12 Dec · Deluxe Double" (D12). */
export function nightDescription(night: LocalDate, roomTypeName: string): string {
  return `Night of ${shortDate(night)} · ${roomTypeName}`;
}

/** "Room 104 is ready for Yonas Kebede" (D20). */
export function roomReadyTitle(roomNumber: string, guestName: string): string {
  return `Room ${roomNumber} is ready for ${guestName}`;
}
