import type { AddDraftItem, BillView, UpdateDraftItem } from "@waldo/contracts";
import { conditionalUpdate, RECORD_CHANGED, withTx, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { isOwner } from "../domain/rules";
import { checkDraft } from "../domain/send-check";
import { readBill } from "./bill-view";
import { isPaying } from "./closing";
import { BILL_CLOSED, BILL_NOT_FOUND, isUniqueViolationOf, NOT_OWNER, SEND } from "./shared";

const ROUND_NOT_FOUND: DomainError = { code: "not_found", message: "No such round" };
const LINE_NOT_FOUND: DomainError = { code: "not_found", message: "No such item on this bill" };
const NOT_ON_MENU: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "serveId", messages: ["This item is not on the menu"] }],
};
const ROUND_SENT: DomainError = {
  code: "conflict",
  message: "This round was sent to the cashier and can no longer be changed",
};
const EMPTY: DomainError = { code: "conflict", message: "Add an item before sending" };
const BILL_PAYING: DomainError = {
  code: "conflict",
  message: "Payment has started on this bill, so it takes no new rounds. Open a new bill",
  details: { reason: "bill_paying" },
};
const OTHER_DRAFT: DomainError = {
  code: "conflict",
  message: "Send or clear the current round first",
};

/**
 * Locks the bill's row for the rest of the transaction, so line changes,
 * a new draft's `seq` and a send on one bill run one at a time (D4).
 */
async function lockBill(tx: Tx, id: string) {
  const [bill] = await tx.$queryRaw<{ ownerId: string; status: string }[]>`
    SELECT "ownerId", status::text AS status FROM "Bill" WHERE id = ${id}::uuid FOR UPDATE`;
  return bill;
}

/** The bill locked and checked for a change by its owner. */
async function ownOpenBill(ctx: Ctx, tx: Tx, id: string): Promise<DomainError | null> {
  const bill = await lockBill(tx, id);
  if (!bill) return BILL_NOT_FOUND;
  if (!isOwner(ctx.actor.id, bill)) return NOT_OWNER;
  if (bill.status !== "open") return BILL_CLOSED;
  return null;
}

/**
 * Adds a serve of a menu item to the bill's draft, creating the draft when
 * there is none (D4): its `seq` is the bill's next number, under the bill's
 * lock. The item's name, serve, station and price are copied onto the line.
 * The same serve with the same note adds to that line. Owner only (D1). A
 * sold-out item is refused with its name; a hidden item or retired serve is
 * not on the menu. Once a part is paid or a charge waits, the bill takes no
 * new rounds (`bill_paying`, EPIC-04/D2); before that, a new line drops the
 * bill's parts back to none, since its total changes (EPIC-04/D3).
 */
export async function addDraftItem(
  ctx: Ctx,
  billId: string,
  input: AddDraftItem,
): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, SEND);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);
  if (!isUuid(input.serveId)) return err(NOT_ON_MENU);
  const note = input.note ? input.note : null;

  return withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
    const refused = await ownOpenBill(ctx, tx, billId);
    if (refused) return err(refused);

    const serve = await tx.menuServe.findUnique({
      where: { id: input.serveId },
      select: {
        id: true,
        name: true,
        price: true,
        retiredAt: true,
        item: {
          select: { id: true, name: true, station: true, soldOutReason: true, hiddenAt: true },
        },
      },
    });
    if (!serve || serve.retiredAt !== null || serve.item.hiddenAt !== null) return err(NOT_ON_MENU);
    if (serve.item.soldOutReason !== null) {
      return err({ code: "conflict", message: `${serve.item.name} is sold out` });
    }

    if (await isPaying(tx, billId)) return err(BILL_PAYING);
    // The parts are made again when payment is next asked for (EPIC-04/D3).
    await tx.billPart.updateMany({
      where: { billId, status: "due" },
      data: { status: "replaced", version: { increment: 1 } },
    });

    const round = await draftOf(ctx, tx, billId);
    const same = await tx.roundItem.findFirst({
      where: { roundId: round.id, serveId: serve.id, note },
      select: { id: true },
    });
    if (same) {
      await tx.roundItem.update({
        where: { id: same.id },
        data: { quantity: { increment: input.quantity } },
      });
    } else {
      await tx.roundItem.create({
        data: {
          id: newId(),
          roundId: round.id,
          menuItemId: serve.item.id,
          serveId: serve.id,
          itemName: serve.item.name,
          serveName: serve.name,
          station: serve.item.station,
          unitPrice: serve.price,
          quantity: input.quantity,
          note,
        },
      });
    }
    return ok(await readBill(tx, billId));
  });
}

/** The bill's draft round, created with the next `seq` when there is none. */
async function draftOf(ctx: Ctx, tx: Tx, billId: string): Promise<{ id: string }> {
  const draft = await tx.round.findFirst({
    where: { billId, status: "draft" },
    select: { id: true },
  });
  if (draft) return draft;
  const last = await tx.round.findFirst({
    where: { billId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  return tx.round.create({
    data: {
      id: newId(),
      billId,
      seq: (last?.seq ?? 0) + 1,
      createdById: ctx.actor.id,
      createdAt: ctx.clock.now(),
    },
    select: { id: true },
  });
}

/** A line of the bill, with its round's status, for a change by the owner. */
async function draftLine(
  ctx: Ctx,
  tx: Tx,
  billId: string,
  lineId: string,
): Promise<Result<{ roundId: string }, DomainError>> {
  const refused = await ownOpenBill(ctx, tx, billId);
  if (refused) return err(refused);
  const line = await tx.roundItem.findFirst({
    where: { id: lineId, round: { billId } },
    select: { roundId: true, round: { select: { status: true } } },
  });
  if (!line) return err(LINE_NOT_FOUND);
  // Sent, approved and served rounds never change (3.3).
  if (line.round.status !== "draft") return err(ROUND_SENT);
  return ok({ roundId: line.roundId });
}

/** Changes a draft line's quantity, and its note when given (`null` clears it). Owner only. */
export async function updateDraftItem(
  ctx: Ctx,
  billId: string,
  lineId: string,
  input: UpdateDraftItem,
): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, SEND);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);
  if (!isUuid(lineId)) return err(LINE_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
    const line = await draftLine(ctx, tx, billId, lineId);
    if (!line.ok) return line;
    await tx.roundItem.update({
      where: { id: lineId },
      data: {
        quantity: input.quantity,
        ...(input.note !== undefined && { note: input.note ? input.note : null }),
      },
    });
    return ok(await readBill(tx, billId));
  });
}

/**
 * Removes a draft line. Removing the last one deletes the draft round:
 * drafts have no history worth keeping (D4). Owner only.
 */
export async function removeDraftItem(
  ctx: Ctx,
  billId: string,
  lineId: string,
): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, SEND);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);
  if (!isUuid(lineId)) return err(LINE_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
    const line = await draftLine(ctx, tx, billId, lineId);
    if (!line.ok) return line;
    await tx.roundItem.delete({ where: { id: lineId } });
    if ((await tx.roundItem.count({ where: { roundId: line.value.roundId } })) === 0) {
      await tx.round.delete({ where: { id: line.value.roundId } });
    }
    return ok(await readBill(tx, billId));
  });
}

/**
 * Sends the owner's draft to the cashier: `draft → pending` (D4). Refuses an
 * empty draft, and lines whose item is sold out or hidden or whose serve is
 * retired, listing them. Lines whose copied name, serve, station or price
 * differ from the menu are refreshed; when a price changed, the draft keeps
 * the new prices and the send stops with `details.reason = "prices_changed"`
 * and the old and new prices, so the cashier only ever approves current
 * prices. The next send goes through. Signals `round.changed` on `cashier`
 * and `floor`.
 */
export async function sendRound(ctx: Ctx, id: string): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, SEND);
  if (!isUuid(id)) return err(ROUND_NOT_FOUND);

  const result = await withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
    const round = await tx.round.findUnique({ where: { id }, select: { billId: true } });
    if (!round) return err(ROUND_NOT_FOUND);
    const refused = await ownOpenBill(ctx, tx, round.billId);
    if (refused) return err(refused);

    const lines = await tx.roundItem.findMany({
      where: { roundId: id, round: { status: "draft" } },
      select: {
        id: true,
        itemName: true,
        serveName: true,
        station: true,
        unitPrice: true,
        serve: {
          select: {
            name: true,
            price: true,
            retiredAt: true,
            item: { select: { name: true, station: true, soldOutReason: true, hiddenAt: true } },
          },
        },
      },
      orderBy: { id: "asc" },
    });
    if (lines.length === 0) {
      const draft = await tx.round.count({ where: { id, status: "draft" } });
      return err(draft > 0 ? EMPTY : RECORD_CHANGED);
    }

    const check = checkDraft(
      lines.map((line) => ({
        ...line,
        current: {
          itemName: line.serve.item.name,
          serveName: line.serve.name,
          station: line.serve.item.station,
          price: line.serve.price,
          soldOut: line.serve.item.soldOutReason !== null,
          hidden: line.serve.item.hiddenAt !== null,
          retired: line.serve.retiredAt !== null,
        },
      })),
    );
    if (check.unavailable.length > 0) {
      const names = check.unavailable.map((line) => line.itemName).join(", ");
      return err({
        code: "conflict",
        message: `Not available any more: ${names}. Remove them and send again`,
        details: { reason: "unavailable", lines: check.unavailable },
      });
    }
    for (const line of check.stale) {
      await tx.roundItem.update({
        where: { id: line.roundItemId },
        data: {
          itemName: line.itemName,
          serveName: line.serveName,
          station: line.station,
          unitPrice: line.price,
        },
      });
    }
    if (check.prices.length > 0) {
      // Committed: the draft now holds the new prices for the next send.
      return err({
        code: "conflict",
        message: "Prices changed since these items were added. Check them and send again",
        details: { reason: "prices_changed", prices: check.prices },
      });
    }

    const sent = await conditionalUpdate(tx.round, {
      where: { id, status: "draft" },
      data: {
        status: "pending",
        sentAt: ctx.clock.now(),
        // A round sent again after a rejection waits for a new decision.
        decidedAt: null,
        decidedById: null,
        rejectReason: null,
        rejectNote: null,
        version: { increment: 1 },
      },
    });
    if (!sent.ok) return sent;
    const event = { type: "round.changed", id } as const;
    ctx.events.add("cashier", event);
    ctx.events.add("floor", event);
    return ok(await readBill(tx, round.billId));
  });
  return result;
}

/**
 * Takes a rejected round back to draft so its owner can edit and send it
 * again (D4): `rejected → draft`. The rejection's reason stays on the round
 * until it is sent. While the bill has another draft,
 * `round_one_draft_per_bill` refuses: "Send or clear the current round
 * first". Signals `round.changed` on `floor`.
 */
export async function editRejectedRound(
  ctx: Ctx,
  id: string,
): Promise<Result<BillView, DomainError>> {
  ctx.access.assert(ctx.actor, SEND);
  if (!isUuid(id)) return err(ROUND_NOT_FOUND);

  let result: Result<BillView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<BillView, DomainError>> => {
      const round = await tx.round.findUnique({ where: { id }, select: { billId: true } });
      if (!round) return err(ROUND_NOT_FOUND);
      const refused = await ownOpenBill(ctx, tx, round.billId);
      if (refused) return err(refused);

      const edited = await conditionalUpdate(tx.round, {
        where: { id, status: "rejected" },
        data: { status: "draft", version: { increment: 1 } },
      });
      if (!edited.ok) return edited;
      ctx.events.add("floor", { type: "round.changed", id });
      return ok(await readBill(tx, round.billId));
    });
  } catch (error) {
    if (isUniqueViolationOf(error, "round_one_draft_per_bill")) return err(OTHER_DRAFT);
    throw error;
  }
  return result;
}
