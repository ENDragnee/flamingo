import type { AssignWaiter, DiningTableView, ShareEvenlyResult } from "@waldo/contracts";
import { versionedUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { lockActiveWaiter, lockActiveWaiters, type Waiter } from "../../staff";
import { shareInBlocks } from "../domain/share-evenly";
import { record, signalled } from "./shared";
import {
  liveTable,
  liveTables,
  snapshot,
  sortTables,
  TABLE_SELECT,
  tableTarget,
  tableView,
} from "./tables";

const ASSIGN = "venue.table.assign";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such table" };
const NOT_A_WAITER: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "waiterId", messages: ["Choose an active waiter"] }],
};
const NO_WAITERS: DomainError = {
  code: "conflict",
  message: "There are no active waiters to share the tables between",
};

/**
 * Gives a live table to an active waiter, or leaves it unassigned with
 * `waiterId: null`, with the version check (DEC-0020). Anyone who is not an
 * active waiter (another role, or deactivated) is refused (D9).
 */
export async function assignWaiter(
  ctx: Ctx,
  id: string,
  input: AssignWaiter,
): Promise<Result<DiningTableView, DomainError>> {
  ctx.access.assert(ctx.actor, ASSIGN);
  if (!isUuid(id)) return err(NOT_FOUND);
  if (input.waiterId !== null && !isUuid(input.waiterId)) return err(NOT_A_WAITER);
  const waiterId = input.waiterId;

  const result = await withTx(ctx.db, async (tx): Promise<Result<DiningTableView, DomainError>> => {
    const before = await liveTable(tx, id);
    if (!before) return err(NOT_FOUND);
    if (waiterId !== null && !(await lockActiveWaiter(tx, waiterId))) return err(NOT_A_WAITER);

    const updated = await versionedUpdate(tx.diningTable, {
      id,
      version: input.version,
      data: { waiterId },
    });
    if (!updated.ok) return updated;
    const after = await tx.diningTable.findUniqueOrThrow({ where: { id }, select: TABLE_SELECT });
    await record(
      ctx,
      tx,
      waiterId === null ? "venue.waiter-unassigned" : "venue.waiter-assigned",
      tableTarget(after),
      snapshot(before),
      snapshot(after),
    );
    return signalled(ctx, ok(await tableView(tx, after)), (table) => table.id);
  });
  return result;
}

/**
 * Shares every live table between the active waiters in one transaction
 * (D9): tables in section order and then label ("T2" before "T10"), waiters
 * by name, one block of neighbouring tables each, the first waiters taking
 * the extra table. One `venue.tables-shared` entry records the whole change.
 * Refused, changing nothing, when there are no active waiters.
 */
export async function shareTablesEvenly(ctx: Ctx): Promise<Result<ShareEvenlyResult, DomainError>> {
  ctx.access.assert(ctx.actor, ASSIGN);

  const result = await withTx(
    ctx.db,
    async (tx): Promise<Result<ShareEvenlyResult, DomainError>> => {
      await tx.$queryRaw`SELECT 1 FROM "DiningTable" WHERE "removedAt" IS NULL FOR UPDATE`;
      const waiters = await lockActiveWaiters(tx);
      if (waiters.length === 0) return err(NO_WAITERS);

      const tables = sortTables(
        await tx.diningTable.findMany({ where: { removedAt: null }, select: TABLE_SELECT }),
      );
      for (const [table, waiter] of shareInBlocks(tables, waiters)) {
        if (table.waiter?.id === waiter.id) continue;
        await tx.diningTable.update({
          where: { id: table.id },
          data: { waiterId: waiter.id, version: { increment: 1 } },
        });
      }
      const after = await liveTables(tx);
      await record(
        ctx,
        tx,
        "venue.tables-shared",
        { type: "venue" },
        {
          tables: tables.map((table) => ({
            label: table.label,
            waiter: table.waiter?.name ?? null,
          })),
        },
        {
          tables: after.map((table) => ({
            label: table.label,
            waiter: table.waiter?.name ?? null,
          })),
        },
      );
      // No live table: nothing changed to tell anyone about.
      if (after.length === 0) return ok({ tables: after });
      return signalled(ctx, ok({ tables: after }), (shared) => shared.tables[0]!.id);
    },
  );
  return result;
}

/**
 * The `waiterRoleLost` listener `createCore()` registers (D10): leaves every
 * table of a waiter who was deactivated or given another role unassigned,
 * in the staff change's transaction, with one audit entry per table. Once
 * that transaction commits, the table board and the cashier hear of it.
 */
export async function unassignWaiter(
  ctx: Ctx,
  tx: Tx,
  waiter: Waiter,
): Promise<(() => void) | void> {
  const tables = await tx.diningTable.findMany({
    where: { waiterId: waiter.id, removedAt: null },
    select: TABLE_SELECT,
  });
  if (tables.length === 0) return;
  for (const table of tables) {
    await tx.diningTable.update({
      where: { id: table.id },
      data: { waiterId: null, version: { increment: 1 } },
    });
    await record(ctx, tx, "venue.waiter-unassigned", tableTarget(table), snapshot(table), {
      ...snapshot(table),
      waiterId: null,
    });
  }
  // In the staff change's transaction, so they are sent once it commits.
  for (const table of tables) {
    const event = { type: "venue.changed", id: table.id } as const;
    ctx.events.add("floor", event);
    ctx.events.add("cashier", event);
  }
}
