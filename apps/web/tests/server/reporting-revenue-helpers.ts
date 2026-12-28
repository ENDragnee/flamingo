import { randomUUID } from "node:crypto";
import { db } from "@/server/db";

/**
 * Fixtures of the revenue report (FEATURE-0703), written as the use cases
 * leave them: business days opened and closed, menu items, and bills with
 * one `served` round, their adjustments, their parts and payments. Line ids
 * are given in line order, so the station split's ties (by line id, D5)
 * are known.
 */

export const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
export const dbDate = (value: string) => new Date(`${value}T00:00:00Z`);

export async function openDayOn(businessDate: string, openedAt: Date, staffId: string) {
  return db.businessDay.create({
    data: { businessDate: dbDate(businessDate), openingFloat: 0, openedAt, openedById: staffId },
  });
}

export async function closeDayAt(id: string, closedAt: Date, staffId: string) {
  await db.businessDay.update({
    where: { id },
    data: {
      status: "closed",
      closedAt,
      closedById: staffId,
      expectedCash: 0,
      countedCash: 0,
      cashDifference: 0,
    },
  });
}

let categories = 0;

/** A menu item with one serve, in a category of its own. */
export async function menuItem(name: string, station: "bar" | "kitchen", price: number) {
  categories += 1;
  const category = await db.menuCategory.create({
    data: { name: `${name} ${categories}`, sortOrder: categories },
  });
  const item = await db.menuItem.create({ data: { categoryId: category.id, name, station } });
  const serve = await db.menuServe.create({ data: { itemId: item.id, name: "Regular", price } });
  return { id: item.id, name, station, price, serveId: serve.id };
}
export type Item = Awaited<ReturnType<typeof menuItem>>;

export interface LineSpec {
  item: Item;
  quantity?: number;
  /** Defaults to the item's price. */
  unitPrice?: number;
  /** Defaults to the item's name. */
  itemName?: string;
  /** An applied line discount of this many santim, or a comp of the whole line. */
  discount?: number;
  comp?: boolean;
  /** The line's id; ids are otherwise ascending in line order. */
  id?: string;
}

export interface PaymentSpec {
  method: "cash" | "card" | "telebirr" | "room";
  amount: number;
  tip?: number;
  at?: Date;
  /** For `room`: the folio the charge is posted on. */
  folioId?: string;
}

interface AdjustmentRow {
  kind: "comp" | "discount_amount";
  value: number;
  amount: number;
  roundItemId: string | null;
}

/** Ascending ids, one per line, so line order is id order. */
const ascendingIds = (count: number) =>
  Array.from({ length: count }, () => randomUUID()).sort((a, b) => (a < b ? -1 : 1));

/**
 * A bill with one served round of `lines`, an optional applied bill
 * discount, and one part per payment, `paid` unless `voided`. A `room`
 * payment posts its `room_charge` line on `folioId`.
 */
export async function bill(options: {
  dayId: string;
  ownerId: string;
  tableId?: string;
  tabName?: string;
  status?: "paid" | "voided";
  lines: LineSpec[];
  billDiscount?: number;
  payments: PaymentSpec[];
}) {
  const status = options.status ?? "paid";
  const closedAt = new Date();
  const created = await db.bill.create({
    data: {
      kind: options.tableId ? "table" : "tab",
      tableId: options.tableId ?? null,
      tabName: options.tableId ? null : (options.tabName ?? "Guest"),
      status,
      ownerId: options.ownerId,
      businessDayId: options.dayId,
      closedAt,
      ...(status === "voided" && { voidedById: options.ownerId, voidReason: "Wrong order" }),
    },
  });
  const round = await db.round.create({
    data: {
      billId: created.id,
      seq: 1,
      status: "served",
      createdById: options.ownerId,
      sentAt: closedAt,
      decidedAt: closedAt,
      decidedById: options.ownerId,
    },
  });
  const ids = ascendingIds(options.lines.length);
  const items = options.lines.map((line, index) => ({
    id: line.id ?? ids[index]!,
    roundId: round.id,
    menuItemId: line.item.id,
    serveId: line.item.serveId,
    itemName: line.itemName ?? line.item.name,
    serveName: "Regular",
    station: line.item.station,
    unitPrice: line.unitPrice ?? line.item.price,
    quantity: line.quantity ?? 1,
  }));
  await db.roundItem.createMany({ data: items });
  const adjustments = options.lines.flatMap((line, index): AdjustmentRow[] => {
    const item = items[index]!;
    if (line.comp) {
      const amount = item.unitPrice * item.quantity;
      return [{ kind: "comp", value: 0, amount, roundItemId: item.id }];
    }
    if (line.discount) {
      const { discount } = line;
      return [{ kind: "discount_amount", value: discount, amount: discount, roundItemId: item.id }];
    }
    return [];
  });
  if (options.billDiscount) {
    adjustments.push({
      kind: "discount_amount",
      value: options.billDiscount,
      amount: options.billDiscount,
      roundItemId: null,
    });
  }
  if (adjustments.length > 0) {
    await db.adjustment.createMany({
      data: adjustments.map((adjustment) => ({
        ...adjustment,
        billId: created.id,
        reason: "Regular",
        status: "applied" as const,
        requestedById: options.ownerId,
      })),
    });
  }
  const payments = [];
  for (const [index, spec] of options.payments.entries()) {
    const part = await db.billPart.create({
      data: {
        billId: created.id,
        index: index + 1,
        mode: options.payments.length === 1 ? "whole" : "even",
        amountDue: spec.amount,
        status: status === "paid" ? "paid" : "due",
        paidAt: status === "paid" ? closedAt : null,
      },
    });
    const payment = await db.payment.create({
      data: {
        billPartId: part.id,
        method: spec.method,
        entry: { cash: "counter", card: "pos", telebirr: "manual", room: "room_charge" }[
          spec.method
        ] as "counter" | "pos" | "manual" | "room_charge",
        ...(spec.method === "card" && { reference: "APP-1" }),
        ...(spec.method === "telebirr" && { reference: "TB-1", manualReason: "Phone confirmed" }),
        amount: spec.amount,
        tip: spec.tip ?? 0,
        takenById: options.ownerId,
        businessDayId: options.dayId,
        ...(spec.at && { at: spec.at }),
      },
    });
    const roomLine =
      spec.method === "room"
        ? await db.folioLine.create({
            data: {
              folioId: spec.folioId!,
              kind: "room_charge",
              paymentId: payment.id,
              amount: spec.amount + (spec.tip ?? 0),
              description: "Bar bill",
              postedById: options.ownerId,
              businessDayId: options.dayId,
            },
          })
        : null;
    payments.push({ part, payment, roomLine });
  }
  return { bill: created, items, payments };
}

/** A late provider confirmation on a part already paid: an overpayment (EPIC-04/D9). */
export async function overpayment(partId: string, dayId: string, amount: number, staffId: string) {
  const charge = await db.gatewayCharge.create({
    data: {
      provider: "simulated",
      method: "telebirr",
      billPartId: partId,
      amount,
      phoneMasked: "09•••••344",
      txRef: `revenue-late-${randomUUID()}`,
      status: "succeeded",
      settledAt: new Date(),
      requestedById: staffId,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  return db.payment.create({
    data: {
      billPartId: partId,
      method: "telebirr",
      entry: "gateway",
      chargeId: charge.id,
      reference: "TB-LATE",
      amount,
      isOverpayment: true,
      takenById: staffId,
      businessDayId: dayId,
    },
  });
}

/** Reverses a folio line, as a correction posts it. */
export const reverseLine = (
  folioId: string,
  line: { id: string; amount: number },
  staffId: string,
  dayId: string | null,
) =>
  db.folioLine.create({
    data: {
      folioId,
      kind: "reversal",
      reversesId: line.id,
      amount: -line.amount,
      reason: "Wrong room",
      description: "Reversal",
      postedById: staffId,
      businessDayId: dayId,
    },
  });
