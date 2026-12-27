import {
  conditionalUpdate,
  type Db,
  type Prisma,
  type RecordChanged,
  type Tx,
  versionedUpdate,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

export const TABLE_SELECT = {
  id: true,
  label: true,
  sectionId: true,
  seats: true,
  version: true,
  waiter: { select: { id: true, name: true } },
  section: { select: { sortOrder: true, name: true } },
} as const satisfies Prisma.DiningTableSelect;
export type TableRow = Prisma.DiningTableGetPayload<{ select: typeof TABLE_SELECT }>;

/** Every live table, in no particular order. */
export function liveTableRows(db: Db | Tx): Promise<TableRow[]> {
  return db.diningTable.findMany({ where: { removedAt: null }, select: TABLE_SELECT });
}

/** A live table, or `null` when there is none with this id. */
export function liveTable(tx: Tx, id: string): Promise<TableRow | null> {
  return tx.diningTable.findFirst({ where: { id, removedAt: null }, select: TABLE_SELECT });
}

export function getTable(tx: Tx, id: string): Promise<TableRow> {
  return tx.diningTable.findUniqueOrThrow({ where: { id }, select: TABLE_SELECT });
}

/** How many live tables the section has. */
export function liveTableCount(tx: Tx, sectionId: string): Promise<number> {
  return tx.diningTable.count({ where: { sectionId, removedAt: null } });
}

export function insertTable(
  tx: Tx,
  table: { label: string; sectionId: string; seats: number; qrCode: string },
): Promise<TableRow> {
  return tx.diningTable.create({
    data: {
      id: newId(),
      label: table.label,
      sectionId: table.sectionId,
      seats: table.seats,
      qrCode: table.qrCode,
    },
    select: TABLE_SELECT,
  });
}

/** Saves a table's fields while it still has `version`, and bumps the version (DEC-0020). */
export function updateTableRow(
  tx: Tx,
  id: string,
  version: number,
  data: { label: string; sectionId: string; seats: number },
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.diningTable, {
    id,
    version,
    data: { label: data.label, sectionId: data.sectionId, seats: data.seats },
  });
}

/** Gives the table to a waiter, or to none, while it still has `version` (DEC-0020). */
export function setWaiterOf(
  tx: Tx,
  id: string,
  version: number,
  waiterId: string | null,
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.diningTable, { id, version, data: { waiterId } });
}

/** Gives the table to a waiter, or to none, whatever its version, and bumps the version. */
export async function moveTableTo(tx: Tx, id: string, waiterId: string | null): Promise<void> {
  await tx.diningTable.update({
    where: { id },
    data: { waiterId, version: { increment: 1 } },
  });
}

/** The waiter's live tables. */
export function tablesOf(tx: Tx, waiterId: string): Promise<TableRow[]> {
  return tx.diningTable.findMany({
    where: { waiterId, removedAt: null },
    select: TABLE_SELECT,
  });
}

/** Holds the table's row until commit. */
export async function lockTable(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "DiningTable" WHERE "id" = ${id}::uuid FOR UPDATE`;
}

/** Holds every live table's row until commit. */
export async function lockLiveTables(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "DiningTable" WHERE "removedAt" IS NULL FOR UPDATE`;
}

/**
 * Removes a live table at `at`, leaving it with no waiter, and bumps its
 * version; `RECORD_CHANGED` when it is removed already.
 */
export function markTableRemoved(
  tx: Tx,
  id: string,
  at: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.diningTable, {
    where: { id, removedAt: null },
    data: { removedAt: at, waiterId: null, version: { increment: 1 } },
  });
}

/**
 * Of these tables, those with an open bill or a booked or seated reservation
 * whose end is still ahead of the database's `now()`.
 */
export async function occupiedTableIds(db: Db | Tx, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT t."id" FROM "DiningTable" t
    WHERE t."id" = ANY(${ids}::uuid[])
      AND (
        EXISTS (SELECT 1 FROM "Bill" b WHERE b."tableId" = t."id" AND b."status" = 'open')
        OR EXISTS (
          SELECT 1 FROM "Reservation" r
          WHERE r."tableId" = t."id"
            AND r."status" IN ('booked', 'seated')
            AND r."endsAt" > now()
        )
      )`;
  return new Set(rows.map((row) => row.id));
}
