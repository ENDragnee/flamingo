import { expect } from "vitest";
import { db } from "@/server/db";

/** The tables the inn seed writes, whose CHECKs it must keep (EPIC-06/D25, EPIC-04/D13). */
const SEEDED_TABLES = [
  "RoomType",
  "Room",
  "RoomStatusLog",
  "Guest",
  "Booking",
  "Folio",
  "FolioLine",
  "Payment",
  "Bill",
  "Round",
  "RoundItem",
  "Ticket",
  "BillPart",
];

/**
 * Evaluates every CHECK constraint of the seeded tables against their rows,
 * from the constraint's own definition in `pg_constraint`, and answers the
 * ones some row fails, as "Table.constraint". Expects the inn's to be there.
 */
export async function failingChecks(): Promise<string[]> {
  const checks = await db.$queryRaw<{ table: string; name: string; definition: string }[]>`
    SELECT c.relname AS "table", k.conname AS name, pg_get_constraintdef(k.oid) AS definition
    FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
    WHERE k.contype = 'c' AND c.relname = ANY(${SEEDED_TABLES})`;
  const names = checks.map((check) => check.name);
  for (const expected of [
    "booking_stay_shape",
    "booking_ended_at",
    "booking_guests",
    "booking_length",
    "folio_closed_at",
    "folio_line_poster",
    "folio_line_shape",
    "guest_names",
    "guest_id_document",
    "room_type_name",
    "room_number_shape",
    "folio_line_description",
    "room_status_log_change",
    "room_ooo_note",
    "payment_entry_method",
    "payment_reference_rules",
    "bill_kind_shape",
  ]) {
    expect(names).toContain(expected);
  }
  const failing: string[] = [];
  for (const check of checks) {
    const condition = check.definition.replace(/^CHECK\s*/, "");
    const [row] = await db.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*) AS count FROM "${check.table}" WHERE NOT ${condition}`,
    );
    if (row!.count > 0n) failing.push(`${check.table}.${check.name}`);
  }
  return failing;
}

/** Pairs of live bookings that hold one room on the same night (`booking_room_no_overlap`). */
export async function roomOverlaps(): Promise<number> {
  const [row] = await db.$queryRaw<{ count: bigint }[]>`
    SELECT count(*) AS count FROM "Booking" a JOIN "Booking" b
      ON a."roomId" = b."roomId" AND a.id < b.id
      AND daterange(a."checkInDate", a."checkOutDate", '[)')
        && daterange(b."checkInDate", b."checkOutDate", '[)')
    WHERE a.status IN ('booked', 'checked_in') AND b.status IN ('booked', 'checked_in')`;
  return Number(row!.count);
}
