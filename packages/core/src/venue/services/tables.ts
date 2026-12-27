import type { CreateDiningTable, DiningTableView, UpdateDiningTable } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { sortTables } from "../domain/labels";
import { isUniqueViolationOf } from "../repositories/db-errors";
import { lockLiveSection } from "../repositories/sections";
import {
  getTable,
  insertTable,
  liveTable,
  liveTableRows,
  lockTable,
  markTableRemoved,
  occupiedTableIds,
  updateTableRow,
  type TableRow,
} from "../repositories/tables";
import { MANAGE, record, signalled } from "./shared";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such table" };
const LABEL_TAKEN: DomainError = {
  code: "conflict",
  message: "Table label already exists",
  fields: [{ field: "label", messages: ["Table label already exists"] }],
};
const NO_SUCH_SECTION: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "sectionId", messages: ["No such section"] }],
};
const OCCUPIED: DomainError = {
  code: "conflict",
  message: "This table has an open bill or a reservation that has not ended",
};

/**
 * Every live table, by section order and then label ("T2" before "T10"),
 * with its waiter and whether it may be removed now, so the screen can
 * disable the action (D7).
 */
export async function listTables(ctx: Ctx): Promise<DiningTableView[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  return liveTables(ctx.db);
}

/**
 * Adds a table to a live section, with a QR code value of its own from the
 * start (D7). Refuses a label a live table has, in any case
 * (`dining_table_label_live`).
 */
export async function createTable(
  ctx: Ctx,
  input: CreateDiningTable,
): Promise<Result<DiningTableView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(input.sectionId)) return err(NO_SUCH_SECTION);
  let result: Result<DiningTableView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<DiningTableView, DomainError>> => {
      if (!(await lockLiveSection(tx, input.sectionId))) return err(NO_SUCH_SECTION);
      const created = await insertTable(tx, {
        label: input.label,
        sectionId: input.sectionId,
        seats: input.seats,
        qrCode: newQrCode(),
      });
      await record(ctx, tx, "venue.table-created", tableTarget(created), null, snapshot(created));
      return signalled(ctx, ok(await tableView(tx, created)), (table) => table.id);
    });
  } catch (error) {
    if (isUniqueViolationOf(error, "dining_table_label_live")) return err(LABEL_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Changes a live table's label and seats, or moves it to another live
 * section, with the version check (DEC-0020). The QR code stays.
 */
export async function updateTable(
  ctx: Ctx,
  id: string,
  input: UpdateDiningTable,
): Promise<Result<DiningTableView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);
  if (!isUuid(input.sectionId)) return err(NO_SUCH_SECTION);
  let result: Result<DiningTableView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<DiningTableView, DomainError>> => {
      const before = await liveTable(tx, id);
      if (!before) return err(NOT_FOUND);
      if (!(await lockLiveSection(tx, input.sectionId))) return err(NO_SUCH_SECTION);
      const updated = await updateTableRow(tx, id, input.version, {
        label: input.label,
        sectionId: input.sectionId,
        seats: input.seats,
      });
      if (!updated.ok) return updated;
      const after = await getTable(tx, id);
      await record(
        ctx,
        tx,
        "venue.table-updated",
        tableTarget(after),
        snapshot(before),
        snapshot(after),
      );
      return signalled(ctx, ok(await tableView(tx, after)), (table) => table.id);
    });
  } catch (error) {
    if (isUniqueViolationOf(error, "dining_table_label_live")) return err(LABEL_TAKEN);
    throw error;
  }
  return result;
}

/**
 * Removes a table by setting `removedAt`, since past bills point at it.
 * Refused while it has an open bill or a booked or seated reservation that
 * has not ended by the database's clock (D7). The table row stays locked
 * until commit; opening a bill on a table should take the same lock.
 * A removed table keeps no waiter.
 */
export async function removeTable(
  ctx: Ctx,
  id: string,
): Promise<Result<DiningTableView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<DiningTableView, DomainError>> => {
    await lockTable(tx, id);
    const before = await liveTable(tx, id);
    if (!before) return err(NOT_FOUND);
    if ((await occupiedTableIds(tx, [id])).has(id)) return err(OCCUPIED);

    const removed = await markTableRemoved(tx, id, ctx.clock.now());
    if (!removed.ok) return removed;
    const after = await getTable(tx, id);
    await record(ctx, tx, "venue.table-removed", tableTarget(before), snapshot(before), null);
    return signalled(ctx, ok(toView(after, false)), (table) => table.id);
  });
  return result;
}

/** Every live table as the screens show it, in floor order. */
export async function liveTables(db: Db | Tx): Promise<DiningTableView[]> {
  const rows = await liveTableRows(db);
  const occupied = await occupiedTableIds(
    db,
    rows.map((row) => row.id),
  );
  return sortTables(rows).map((row) => toView(row, !occupied.has(row.id)));
}

/** 16 random bytes in base64url: unguessable, never derived from the label (D7). */
function newQrCode(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
}

export async function tableView(db: Db | Tx, row: TableRow): Promise<DiningTableView> {
  return toView(row, !(await occupiedTableIds(db, [row.id])).has(row.id));
}

function toView(row: TableRow, removable: boolean): DiningTableView {
  return {
    id: row.id,
    label: row.label,
    sectionId: row.sectionId,
    seats: row.seats,
    waiter: row.waiter,
    removable,
    version: row.version,
  };
}

export const tableTarget = (table: TableRow) =>
  ({ type: "table", id: table.id, label: table.label }) as const;

export const snapshot = (table: TableRow) => ({
  label: table.label,
  sectionId: table.sectionId,
  section: table.section.name,
  seats: table.seats,
  waiterId: table.waiter?.id ?? null,
});
