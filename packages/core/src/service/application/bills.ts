import type { BillView, MoveTab, OpenBill, OpenTab } from "@waldo/contracts";
import { conditionalUpdate, withTx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { openDayOf } from "../../settings";
import { canUseTable, isOwner } from "../domain/rules";
import { readBill } from "./bill-view";
import {
  APPROVE,
  BILL_NOT_FOUND,
  DAY_NOT_OPEN,
  isUniqueViolationOf,
  NOT_OWNER,
  OPEN_BILL,
  OPEN_TAB,
  TABLE_NOT_FOUND,
} from "./shared";

const ONE_OPEN_PER_TABLE = "bill_one_open_per_table";

const TABLE_LOCKED: DomainError = {
  code: "forbidden",
  message: "This table is assigned to another waiter",
  details: { reason: "table_locked" },
};
const TABLE_TAKEN: DomainError = {
  code: "conflict",
  message: "That table already has a bill",
};
const NOT_A_TAB: DomainError = {
  code: "record_changed",
  message: "This record was already handled",
};

/** What `openTableBill` found or made: `created` is false for the table's existing bill. */
export interface OpenedBill {
  bill: BillView;
  created: boolean;
}

/**
 * Opens a bill on a live table, or returns the one already open there
 * ("Table already has a bill"; EPIC-03/D3). A waiter may use only a table
 * assigned to them or unassigned (D1). A new bill needs an open business
 * day (D2). When two waiters open a free table at once, the second insert
 * hits `bill_one_open_per_table` and gets the first waiter's bill. Signals
 * `bill.changed` on `floor` and `cashier` for a new bill only.
 */
export async function openTableBill(
  ctx: Ctx,
  input: OpenBill,
): Promise<Result<OpenedBill, DomainError>> {
  ctx.access.assert(ctx.actor, OPEN_BILL);
  if (!isUuid(input.tableId)) return err(TABLE_NOT_FOUND);
  const { tableId } = input;

  let result: Result<OpenedBill, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<OpenedBill, DomainError>> => {
      const table = await tx.diningTable.findFirst({
        where: { id: tableId, removedAt: null },
        select: { id: true, waiterId: true },
      });
      if (!table) return err(TABLE_NOT_FOUND);
      if (!canUseTable(ctx.actor.id, table)) return err(TABLE_LOCKED);

      const existing = await tx.bill.findFirst({
        where: { tableId, status: "open" },
        select: { id: true },
      });
      if (existing) return ok({ bill: await readBill(tx, existing.id), created: false });

      const day = await openDayOf(tx);
      if (!day) return err(DAY_NOT_OPEN);
      const { id } = await tx.bill.create({
        data: {
          id: newId(),
          kind: "table",
          tableId,
          ownerId: ctx.actor.id,
          businessDayId: day.id,
          openedAt: ctx.clock.now(),
        },
        select: { id: true },
      });
      return ok({ bill: await readBill(tx, id), created: true });
    });
  } catch (error) {
    if (!isUniqueViolationOf(error, ONE_OPEN_PER_TABLE)) throw error;
    // Another waiter opened it at the same moment: theirs is the table's bill.
    const winner = await ctx.db.bill.findFirst({
      where: { tableId, status: "open" },
      select: { id: true },
    });
    if (!winner) throw error;
    return ok({ bill: await readBill(ctx.db, winner.id), created: false });
  }

  if (result.ok && result.value.created) billChanged(ctx, result.value.bill.id);
  return result;
}

/**
 * Opens a tab under a guest name, with no table, owned by whoever opens it
 * (waiter or bartender). Needs an open business day (D2).
 */
export async function openTab(ctx: Ctx, input: OpenTab): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, OPEN_TAB);
  const result = await withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
    const day = await openDayOf(tx);
    if (!day) return err(DAY_NOT_OPEN);
    const { id } = await tx.bill.create({
      data: {
        id: newId(),
        kind: "tab",
        tabName: input.tabName,
        ownerId: ctx.actor.id,
        businessDayId: day.id,
        openedAt: ctx.clock.now(),
      },
      select: { id: true },
    });
    return ok(await readBill(tx, id));
  });
  if (result.ok) billChanged(ctx, result.value.id);
  return result;
}

/**
 * Moves the owner's open tab onto a free table they may use (D3): one
 * conditional update to `kind = table`. The rounds stay on the bill, so
 * they carry over. A table that has, or just got, an open bill is refused
 * by `bill_one_open_per_table`: "That table already has a bill".
 */
export async function moveTab(
  ctx: Ctx,
  id: string,
  input: MoveTab,
): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, OPEN_TAB);
  if (!isUuid(id)) return err(BILL_NOT_FOUND);
  if (!isUuid(input.tableId)) return err(TABLE_NOT_FOUND);
  const { tableId } = input;

  let result: Result<BillView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
      const bill = await tx.bill.findUnique({ where: { id }, select: { ownerId: true } });
      if (!bill) return err(BILL_NOT_FOUND);
      if (!isOwner(ctx.actor.id, bill)) return err(NOT_OWNER);

      const table = await tx.diningTable.findFirst({
        where: { id: tableId, removedAt: null },
        select: { waiterId: true },
      });
      if (!table) return err(TABLE_NOT_FOUND);
      if (!canUseTable(ctx.actor.id, table)) return err(TABLE_LOCKED);

      const moved = await conditionalUpdate(tx.bill, {
        where: { id, kind: "tab", status: "open", ownerId: ctx.actor.id },
        data: { kind: "table", tableId, version: { increment: 1 } },
      });
      if (!moved.ok) return err(NOT_A_TAB);
      return ok(await readBill(tx, id));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ONE_OPEN_PER_TABLE)) return err(TABLE_TAKEN);
    throw error;
  }
  if (result.ok) billChanged(ctx, id);
  return result;
}

/**
 * One bill with its rounds, for its owner, for anyone who opens bills on the
 * floor, and for the cashier.
 */
export async function getBill(ctx: Ctx, id: string): Promise<Result<BillView, DomainError>> {
  const readers = [OPEN_BILL, OPEN_TAB, APPROVE] as const;
  if (!readers.some((permission) => ctx.access.can(ctx.actor, permission))) {
    ctx.access.assert(ctx.actor, OPEN_BILL);
  }
  if (!isUuid(id)) return err(BILL_NOT_FOUND);
  const exists = await ctx.db.bill.count({ where: { id } });
  if (exists === 0) return err(BILL_NOT_FOUND);
  return ok(await readBill(ctx.db, id));
}

function billChanged(ctx: Ctx, id: string): void {
  const event = { type: "bill.changed", id } as const;
  ctx.events.add("floor", event);
  ctx.events.add("cashier", event);
}
