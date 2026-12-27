import type { ReservationStatus, ReservationView } from "@waldo/contracts";
import { isLate, windowMinutes } from "./reservation";

/** A reservation as the repositories read it (`RESERVATION_SELECT`). */
export interface ReservationRecord {
  id: string;
  guestName: string;
  phone: string;
  partySize: number;
  startsAt: Date;
  endsAt: Date;
  sectionId: string | null;
  tableId: string | null;
  status: ReservationStatus;
  overCapacityOk: boolean;
  note: string | null;
  billId: string | null;
  createdAt: Date;
  seatedAt: Date | null;
  endedAt: Date | null;
  version: number;
  createdBy: { id: string; name: string };
  section: { id: string; name: string } | null;
  table: { id: string; label: string; seats: number; section: { id: string; name: string } } | null;
}

/**
 * The screen's view of a reservation (D11): the phone only when `showPhone`
 * (`lounge.reservation.contact`, D12), and the late flag as of `now`. A
 * table booking's section is its table's current one (D3).
 */
export function toReservationView(
  row: ReservationRecord,
  { now, showPhone }: { now: Date; showPhone: boolean },
): ReservationView {
  const section = row.section ?? row.table?.section;
  if (!section) throw new Error(`Reservation ${row.id} has neither a section nor a table`);
  return {
    id: row.id,
    guestName: row.guestName,
    ...(showPhone && { phone: row.phone }),
    partySize: row.partySize,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    minutes: windowMinutes(row),
    place: row.sectionId !== null ? "section" : "table",
    section: { id: section.id, name: section.name },
    table: row.table && { id: row.table.id, label: row.table.label, seats: row.table.seats },
    status: row.status,
    late: isLate(row, now),
    overCapacityOk: row.overCapacityOk,
    note: row.note,
    billId: row.billId,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    seatedAt: row.seatedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    version: row.version,
  };
}
