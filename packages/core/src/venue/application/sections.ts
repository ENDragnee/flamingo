import type { CreateSection, ReorderSections, SectionView, UpdateSection } from "@waldo/contracts";
import { conditionalUpdate, RECORD_CHANGED, versionedUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { isUniqueViolationOf, MANAGE, record, signalled } from "./shared";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such section" };
const NAME_TAKEN: DomainError = {
  code: "conflict",
  message: "Section name already exists",
  fields: [{ field: "name", messages: ["Section name already exists"] }],
};
const HAS_TABLES: DomainError = {
  code: "conflict",
  message: "This section still has tables. Move or remove its tables first",
};
const NOT_EVERY_SECTION: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "ids", messages: ["Send every section once, in the new order"] }],
};

const SECTION_SELECT = { id: true, name: true, sortOrder: true, version: true } as const;

/** Every live section, in floor order. */
export async function listSections(ctx: Ctx): Promise<SectionView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  return ctx.db.section.findMany({
    where: { removedAt: null },
    select: SECTION_SELECT,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

/**
 * Adds a section after the others. Refuses a name a live section has, in any
 * case (`section_name_live`); a removed section's name may be reused (D8).
 */
export async function addSection(
  ctx: Ctx,
  input: CreateSection,
): Promise<Result<SectionView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  let result: Result<SectionView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<SectionView, DomainError>> => {
      const last = await tx.section.findFirst({
        where: { removedAt: null },
        orderBy: { sortOrder: "desc" },
        select: { sortOrder: true },
      });
      const created = await tx.section.create({
        data: { id: newId(), name: input.name, sortOrder: (last?.sortOrder ?? -1) + 1 },
        select: SECTION_SELECT,
      });
      await record(ctx, tx, "venue.section-created", target(created), null, snapshot(created));
      return signalled(ctx, ok(created), (section) => section.id);
    });
  } catch (error) {
    if (isUniqueViolationOf(error, "section_name_live")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

/** Renames a live section, with the version check (DEC-0020). */
export async function renameSection(
  ctx: Ctx,
  id: string,
  input: UpdateSection,
): Promise<Result<SectionView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);
  let result: Result<SectionView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<SectionView, DomainError>> => {
      const before = await liveSection(tx, id);
      if (!before) return err(NOT_FOUND);
      const updated = await versionedUpdate(tx.section, {
        id,
        version: input.version,
        data: { name: input.name },
      });
      if (!updated.ok) return updated;
      const after = await tx.section.findUniqueOrThrow({ where: { id }, select: SECTION_SELECT });
      await record(
        ctx,
        tx,
        "venue.section-renamed",
        target(after),
        snapshot(before),
        snapshot(after),
      );
      return signalled(ctx, ok(after), (section) => section.id);
    });
  } catch (error) {
    if (isUniqueViolationOf(error, "section_name_live")) return err(NAME_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Puts the live sections in the order of `ids`, in one transaction. `ids`
 * must name every live section once; a list made before a section was added
 * or removed is refused with `record_changed`. Two admins reordering at once
 * is harmless: the last order wins (D3).
 */
export async function reorderSections(
  ctx: Ctx,
  input: ReorderSections,
): Promise<Result<SectionView[], DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!input.ids.every(isUuid)) return err(NOT_EVERY_SECTION);

  const result = await withTx(ctx.db, async (tx): Promise<Result<SectionView[], DomainError>> => {
    await tx.$queryRaw`SELECT 1 FROM "Section" WHERE "removedAt" IS NULL FOR UPDATE`;
    const before = await tx.section.findMany({
      where: { removedAt: null },
      select: SECTION_SELECT,
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const live = new Set(before.map((section) => section.id));
    if (input.ids.length !== live.size) return err(RECORD_CHANGED);
    if (!input.ids.every((id) => live.has(id))) return err(RECORD_CHANGED);

    for (const [sortOrder, id] of input.ids.entries()) {
      await tx.section.update({ where: { id }, data: { sortOrder } });
    }
    const after = await tx.section.findMany({
      where: { removedAt: null },
      select: SECTION_SELECT,
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    await record(
      ctx,
      tx,
      "venue.sections-reordered",
      { type: "venue" },
      { order: before.map((section) => section.name) },
      { order: after.map((section) => section.name) },
    );
    return signalled(ctx, ok(after), (sections) => sections[0]!.id);
  });
  return result;
}

/**
 * Removes a section by setting `removedAt`; past tables, reservations and
 * booking requests still point at it (D8). Refused while it has live tables.
 * The section row stays locked until commit, so no table is added to it or
 * moved into it meanwhile.
 */
export async function removeSection(
  ctx: Ctx,
  id: string,
): Promise<Result<SectionView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<SectionView, DomainError>> => {
    await tx.$queryRaw`SELECT 1 FROM "Section" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const before = await liveSection(tx, id);
    if (!before) return err(NOT_FOUND);
    if ((await tx.diningTable.count({ where: { sectionId: id, removedAt: null } })) > 0) {
      return err(HAS_TABLES);
    }
    const removed = await conditionalUpdate(tx.section, {
      where: { id, removedAt: null },
      data: { removedAt: ctx.clock.now(), version: { increment: 1 } },
    });
    if (!removed.ok) return removed;
    const after = await tx.section.findUniqueOrThrow({ where: { id }, select: SECTION_SELECT });
    await record(ctx, tx, "venue.section-removed", target(before), snapshot(before), null);
    return signalled(ctx, ok(after), (section) => section.id);
  });
  return result;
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

function liveSection(tx: Tx, id: string) {
  return tx.section.findFirst({ where: { id, removedAt: null }, select: SECTION_SELECT });
}

const target = (section: SectionView) =>
  ({ type: "section", id: section.id, label: section.name }) as const;

const snapshot = ({ name, sortOrder }: SectionView) => ({ name, sortOrder });
