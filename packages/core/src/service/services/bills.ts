import type { BillView, MoveTab, OpenBill, OpenTab } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Tx } from "@waldo/db";
import type { Ctx, DomainError } from "../../context";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import { canUseTable, isOwner } from "../domain/rules";
import {
  billExists,
  findBillOwner,
  findOpenBillOfTable,
  insertTab,
  insertTableBill,
  insertTableBillUnlessTaken,
  moveTabToTable,
} from "../repositories/bills";
import { isUniqueViolationOf } from "../repositories/errors";
import { findLiveTable, findLiveTableWaiter } from "../repositories/tables";
import { readBill } from "./bill-view";
import {
  APPROVE,
  BILL_NOT_FOUND,
  DAY_NOT_OPEN,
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
      const table = await findLiveTable(tx, tableId);
      if (!table) return err(TABLE_NOT_FOUND);
      if (!canUseTable(ctx.actor.id, table)) return err(TABLE_LOCKED);

      const existing = await findOpenBillOfTable(tx, tableId);
      if (existing) return ok({ bill: await readBill(tx, existing.id), created: false });

      const day = await openDayOf(tx);
      if (!day) return err(DAY_NOT_OPEN);
      const { id } = await insertTableBill(tx, {
        tableId,
        ownerId: ctx.actor.id,
        businessDayId: day.id,
        openedAt: ctx.clock.now(),
      });
      billChanged(ctx, id);
      return ok({ bill: await readBill(tx, id), created: true });
    });
  } catch (error) {
    if (!isUniqueViolationOf(error, ONE_OPEN_PER_TABLE)) throw error;
    // Another waiter opened it at the same moment: theirs is the table's bill.
    const winner = await findOpenBillOfTable(ctx.db, tableId);
    if (!winner) throw error;
    return ok({ bill: await readBill(ctx.db, winner.id), created: false });
  }
  return result;
}

const TABLE_HAS_BILL: DomainError = {
  code: "conflict",
  message: "That table already has an open bill. Choose another table.",
  details: { reason: "table_has_bill" },
};

/**
 * Opens a bill on a live table owned by `ownerId`, inside the caller's
 * transaction: `lounge` seating a reservation (EPIC-05/D8). The caller has
 * checked its own permission and chosen the owner. Needs the open business
 * day (`day_not_open`) and refuses a table with an open bill
 * (`table_has_bill`), also one opened at the same moment, without aborting
 * `tx`. Signals `bill.changed` on `floor` and `cashier`.
 */
export async function openBillForSeating(
  ctx: Pick<Ctx, "clock" | "events">,
  tx: Tx,
  input: { tableId: string; ownerId: string },
): Promise<Result<{ id: string }, DomainError>> {
  const table = await findLiveTable(tx, input.tableId);
  if (!table) return err(TABLE_NOT_FOUND);
  const day = await openDayOf(tx);
  if (!day) return err(DAY_NOT_OPEN);
  if (await findOpenBillOfTable(tx, input.tableId)) return err(TABLE_HAS_BILL);
  const bill = await insertTableBillUnlessTaken(tx, {
    tableId: input.tableId,
    ownerId: input.ownerId,
    businessDayId: day.id,
    openedAt: ctx.clock.now(),
  });
  if (!bill) return err(TABLE_HAS_BILL);
  billChanged(ctx, bill.id);
  return ok(bill);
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
    const { id } = await insertTab(tx, {
      tabName: input.tabName,
      ownerId: ctx.actor.id,
      businessDayId: day.id,
      openedAt: ctx.clock.now(),
    });
    billChanged(ctx, id);
    return ok(await readBill(tx, id));
  });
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
      const bill = await findBillOwner(tx, id);
      if (!bill) return err(BILL_NOT_FOUND);
      if (!isOwner(ctx.actor.id, bill)) return err(NOT_OWNER);

      const table = await findLiveTableWaiter(tx, tableId);
      if (!table) return err(TABLE_NOT_FOUND);
      if (!canUseTable(ctx.actor.id, table)) return err(TABLE_LOCKED);

      const moved = await moveTabToTable(tx, id, ctx.actor.id, tableId);
      if (!moved.ok) return err(NOT_A_TAB);
      billChanged(ctx, id);
      return ok(await readBill(tx, id));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, ONE_OPEN_PER_TABLE)) return err(TABLE_TAKEN);
    throw error;
  }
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
  if (!(await billExists(ctx.db, id))) return err(BILL_NOT_FOUND);
  return ok(await readBill(ctx.db, id));
}

/** `bill.changed` on `floor` and `cashier`, added inside the write's transaction. */
function billChanged(ctx: Pick<Ctx, "events">, id: string): void {
  const event = { type: "bill.changed", id } as const;
  ctx.events.add("floor", event);
  ctx.events.add("cashier", event);
}
