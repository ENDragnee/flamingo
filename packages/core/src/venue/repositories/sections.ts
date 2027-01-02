import {
  conditionalUpdate,
  type Db,
  type Prisma,
  type RecordChanged,
  type Tx,
  versionedUpdate,
} from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

export const SECTION_SELECT = {
  id: true,
  name: true,
  sortOrder: true,
  version: true,
} as const;
export type SectionRow = Prisma.SectionGetPayload<{
  select: typeof SECTION_SELECT;
}>;

/** Every live section, in floor order. */
export function liveSections(db: Db | Tx): Promise<SectionRow[]> {
  return db.section.findMany({
    where: { removedAt: null },
    select: SECTION_SELECT,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

const SECTION_TABLES_SELECT = {
  id: true,
  name: true,
  tables: { where: { removedAt: null }, select: { id: true, label: true, seats: true } },
} as const satisfies Prisma.SectionSelect;
export type SectionTables = Prisma.SectionGetPayload<{ select: typeof SECTION_TABLES_SELECT }>;

/** Every live section, in floor order, with its live tables in no particular order. */
export function liveSectionsWithTables(db: Db | Tx): Promise<SectionTables[]> {
  return db.section.findMany({
    where: { removedAt: null },
    select: SECTION_TABLES_SELECT,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

/** Adds a section after the live ones. */
export async function insertSection(tx: Tx, name: string): Promise<SectionRow> {
  const last = await tx.section.findFirst({
    where: { removedAt: null },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  return tx.section.create({
    data: { id: newId(), name, sortOrder: (last?.sortOrder ?? -1) + 1 },
    select: SECTION_SELECT,
  });
}

/** A live section, or `null` when there is none with this id. */
export function liveSection(tx: Tx, id: string): Promise<SectionRow | null> {
  return tx.section.findFirst({
    where: { id, removedAt: null },
    select: SECTION_SELECT,
  });
}

export function getSection(tx: Tx, id: string): Promise<SectionRow> {
  return tx.section.findUniqueOrThrow({
    where: { id },
    select: SECTION_SELECT,
  });
}

/** Renames a section while it still has `version`, and bumps the version (DEC-0020). */
export function renameSectionRow(
  tx: Tx,
  id: string,
  version: number,
  name: string,
): Promise<Result<unknown, RecordChanged>> {
  return versionedUpdate(tx.section, { id, version, data: { name } });
}

/** Holds every live section's row until commit. */
export async function lockLiveSections(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Section" WHERE "removedAt" IS NULL FOR UPDATE`;
}

export async function setSectionSortOrder(tx: Tx, id: string, sortOrder: number): Promise<void> {
  await tx.section.update({ where: { id }, data: { sortOrder } });
}

/** Holds the section's row until commit. */
export async function lockSection(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "Section" WHERE "id" = ${id}::uuid FOR UPDATE`;
}

/** Removes a live section at `at` and bumps its version; `RECORD_CHANGED` when it is removed already. */
export function markSectionRemoved(
  tx: Tx,
  id: string,
  at: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.section, {
    where: { id, removedAt: null },
    data: { removedAt: at, version: { increment: 1 } },
  });
}

/**
 * A live section, locked against removal until the transaction ends, for a
 * table being added to it or moved into it.
 */
export async function lockLiveSection(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Section" WHERE "id" = ${id}::uuid AND "removedAt" IS NULL FOR SHARE`;
  return rows.length === 1;
}

/**
 * Does the section have a booked section reservation ("any table in the
 * section") whose end is still ahead of the database's `now()`? Such a
 * booking holds no table yet, so the table check does not see it
 * (EPIC-05/D15).
 */
export async function hasSectionBooking(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Reservation"
    WHERE "sectionId" = ${id}::uuid AND "status" = 'booked' AND "endsAt" > now()
    LIMIT 1`;
  return rows.length > 0;
}
