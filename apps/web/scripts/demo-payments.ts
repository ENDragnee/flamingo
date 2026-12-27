// Flamingo's demo bill payments for `pnpm db:seed` (FEATURE-0412, task
// 12.1): the `simulated` provider for Telebirr, CBE Birr and Card, and, on
// the demo day `demo-service.ts` opened, five bills with served rounds that
// show each payment state: paid in cash with a tip, split evenly with one
// part paid by Telebirr through the provider, split by item with one part
// paid by hand, a discount and a comp applied, and a discount waiting for
// admin. It needs the demo menu, tables and staff, so it runs after
// `seedDemoData` and `seedDemoService`.
//
// The rows are written as the billing use cases write them (EPIC-04/D3 to
// D5, D8, D10), with the amounts from `@waldo/core/billing`'s own rules, so
// every CHECK and trigger of EPIC-04/D13 holds. Like `demo-service.ts` it
// writes no audit entries.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import {
  billTotals,
  holdersOf,
  needsApproval,
  splitByItem,
  splitEvenly,
  type TotalAdjustment,
} from "@waldo/core/billing";
import { REGULAR_SERVE } from "@waldo/core/menu";
import { billLabel } from "@waldo/core/service";
import { withTx, type Db, type PaymentMethod, type Station, type Tx } from "@waldo/db";
import { etb, santim } from "@waldo/shared";

/** The demo staff `demo-service.ts` adds, by key, as far as this file uses them. */
const STAFF_EMAIL = {
  W1: "abel@demo.flamingo.test",
  W2: "hana@demo.flamingo.test",
  W4: "yonatan@demo.flamingo.test",
  W5: "eden@demo.flamingo.test",
  W6: "nahom@demo.flamingo.test",
  C1: "dawit@demo.flamingo.test",
} as const;
type StaffKey = keyof typeof STAFF_EMAIL;

/** The gateway methods the demo sends to `simulated` (EPIC-04/D12, DEC-0043). */
export const DEMO_PROVIDER_METHODS = ["telebirr", "cbe_birr", "card"] as const;

/** `VenueSettings.discountLimit`'s column default, for a database with no settings row. */
const DEFAULT_DISCOUNT_LIMIT = 20_000;

/** An order line: item name, quantity, and the serve when it is not "Regular". */
type Line = readonly [item: string, quantity: number, serve?: string];

/** How a part is paid. `at` is minutes ago. */
type DemoPayment =
  | { kind: "cash"; tip: number; at: number }
  | { kind: "gateway"; method: "telebirr"; phoneMasked: string; tip: number; at: number }
  | { kind: "manual"; method: "cbe_birr"; reference: string; reason: string; at: number };

/** A discount or comp: `line` is the index of the line it is on, none for the whole bill. */
interface DemoAdjustment {
  kind: "discount_percent" | "discount_amount" | "comp";
  /** Basis points for a percentage, santim for an amount, 0 for a comp. */
  value: number;
  line?: number;
  reason: string;
  /** Minutes ago it was asked for. */
  at: number;
}

interface DemoPaymentBill {
  table: string;
  owner: StaffKey;
  /** Minutes ago it was opened; its one round was approved two minutes later. */
  opened: number;
  /** Minutes ago the round was served. */
  served: number;
  lines: Line[];
  adjustments?: DemoAdjustment[];
  /**
   * How it is split: none leaves the bill without parts, as a waiting
   * discount does; `whole`, `even` (in `parts`) or by item, each part
   * listing the line indexes and units it takes.
   */
  split?:
    | { mode: "whole" }
    | { mode: "even"; parts: number }
    | { mode: "by_item"; parts: (readonly [line: number, quantity: number])[][] };
  /** Payments by part index (1-based); the other parts stay due. */
  paid?: Record<number, DemoPayment>;
}

/** The demo day's payment bills, each on a table EPIC-03's demo leaves free. */
export const DEMO_PAYMENT_BILLS: DemoPaymentBill[] = [
  {
    // Paid in full in cash with a 100 birr tip: closed, so L3 is free again.
    table: "L3",
    owner: "W2",
    opened: 150,
    served: 130,
    lines: [
      ["Kitfo", 1],
      ["Shiro", 1],
      ["St. George", 2],
    ],
    split: { mode: "whole" },
    paid: { 1: { kind: "cash", tip: 10_000, at: 70 } },
  },
  {
    // Split evenly in two: part 1 paid by Telebirr through the simulated
    // provider with a 50 birr tip, part 2 still due.
    table: "L5",
    owner: "W1",
    opened: 85,
    served: 60,
    lines: [
      ["Special tibs", 2],
      ["Habesha", 3],
      ["Coca-Cola", 2],
    ],
    split: { mode: "even", parts: 2 },
    paid: {
      1: { kind: "gateway", method: "telebirr", phoneMasked: "09•••••208", tip: 5_000, at: 20 },
    },
  },
  {
    // Split by item: part 1 paid by CBE Birr typed in by hand, on the
    // review list; part 2 still due.
    table: "T1",
    owner: "W4",
    opened: 70,
    served: 45,
    lines: [
      ["Grilled tilapia", 1],
      ["Doro wat", 1],
      ["Fresh mango juice", 2],
    ],
    split: {
      mode: "by_item",
      parts: [
        [
          [0, 1],
          [2, 1],
        ],
        [
          [1, 1],
          [2, 1],
        ],
      ],
    },
    paid: {
      1: {
        kind: "manual",
        method: "cbe_birr",
        reference: "FT26361DEMO7",
        reason: "The CBE Birr charge did not answer; the guest showed the bank's SMS",
        at: 15,
      },
    },
  },
  {
    // A comp and a 10% discount, both within the limit: applied, the bill
    // waiting for payment.
    table: "V1",
    owner: "W6",
    opened: 55,
    served: 35,
    lines: [
      ["Special tibs", 1],
      ["Shiro", 1],
      ["Macchiato", 1],
    ],
    adjustments: [
      { kind: "comp", value: 0, line: 2, reason: "The macchiato came out cold", at: 30 },
      { kind: "discount_percent", value: 1_000, reason: "Regular guest", at: 25 },
    ],
    split: { mode: "whole" },
  },
  {
    // A 500 birr discount above the 200 birr limit: waiting for admin, so
    // payment is locked.
    table: "B1",
    owner: "W5",
    opened: 40,
    served: 20,
    lines: [
      ["Negroni", 4],
      ["Loaded fries", 2],
    ],
    adjustments: [
      {
        kind: "discount_amount",
        value: 50_000,
        reason: "Birthday group; the manager promised 500 birr off",
        at: 10,
      },
    ],
  },
];

/** Rows `seedDemoPayments` added, by kind. All zero when they were already there. */
export interface DemoPaymentsResult {
  providers: number;
  bills: number;
  rounds: number;
  tickets: number;
  adjustments: number;
  parts: number;
  charges: number;
  payments: number;
  notifications: number;
}

export interface SeedDemoPaymentsOptions {
  generateId: () => string;
  /** "Now" for the demo's times. */
  now?: Date;
}

/**
 * Adds the `simulated` provider for Telebirr, CBE Birr and Card where the
 * method has no row (an admin's choice is never changed), then, on the demo
 * day (the open business day the demo cashier opened), each demo payment
 * bill whose table has no bill that day. A second run adds nothing, and a
 * database whose demo day was closed, or that never had one, gets no bills.
 */
export async function seedDemoPayments(
  db: Db,
  { generateId, now = new Date() }: SeedDemoPaymentsOptions,
): Promise<DemoPaymentsResult> {
  const added: DemoPaymentsResult = {
    providers: 0,
    bills: 0,
    rounds: 0,
    tickets: 0,
    adjustments: 0,
    parts: 0,
    charges: 0,
    payments: 0,
    notifications: 0,
  };
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  async function addBill(
    tx: Tx,
    bill: DemoPaymentBill,
    at: {
      dayId: string;
      tableId: string;
      staff: Map<StaffKey, string>;
      cashier: string;
      limit: number;
    },
  ): Promise<void> {
    const ownerId = at.staff.get(bill.owner)!;
    const billId = generateId();
    await tx.bill.create({
      data: {
        id: billId,
        kind: "table",
        tableId: at.tableId,
        ownerId,
        businessDayId: at.dayId,
        openedAt: ago(bill.opened),
      },
    });
    added.bills += 1;

    // One round, approved, then served at both stations, which serves it
    // (EPIC-03/D5): tickets need an approved round (`ticket_needs_approved_round`).
    const approvedAt = ago(bill.opened - 2);
    const roundId = generateId();
    await tx.round.create({
      data: {
        id: roundId,
        billId,
        seq: 1,
        status: "approved",
        createdById: ownerId,
        createdAt: ago(bill.opened - 1),
        sentAt: ago(bill.opened - 1),
        decidedAt: approvedAt,
        decidedById: at.cashier,
      },
    });
    added.rounds += 1;

    const lines: { id: string; station: Station; unitPrice: number; quantity: number }[] = [];
    for (const line of bill.lines) {
      const serve = await serveOf(tx, line);
      const id = generateId();
      await tx.roundItem.create({
        data: {
          id,
          roundId,
          menuItemId: serve.item.id,
          serveId: serve.id,
          itemName: line[0],
          serveName: serve.name,
          station: serve.item.station,
          unitPrice: serve.price,
          quantity: line[1],
        },
      });
      lines.push({ id, station: serve.item.station, unitPrice: serve.price, quantity: line[1] });
    }

    for (const station of ["bar", "kitchen"] as const) {
      const ids = lines.filter((line) => line.station === station).map((line) => line.id);
      if (ids.length === 0) continue;
      const ticketId = generateId();
      await tx.ticket.create({
        data: {
          id: ticketId,
          roundId,
          businessDayId: at.dayId,
          station,
          number: await nextNumber(tx, at.dayId, station),
          status: "served",
          approvedAt,
          readyAt: ago(bill.served + 3),
          servedAt: ago(bill.served),
          servedById: ownerId,
        },
      });
      added.tickets += 1;
      await tx.roundItem.updateMany({ where: { id: { in: ids } }, data: { ticketId } });
    }
    await tx.round.update({ where: { id: roundId }, data: { status: "served" } });

    // Adjustments in the order they were asked for (D5): each is applied
    // unless it brings the bill's applied ones above the limit.
    const applied: TotalAdjustment[] = [];
    for (const adjustment of bill.adjustments ?? []) {
      const id = generateId();
      const roundItemId = adjustment.line === undefined ? null : lines[adjustment.line]!.id;
      const candidate = { id, kind: adjustment.kind, value: adjustment.value, roundItemId };
      const totals = billTotals(lines, [...applied, candidate]);
      const amount = totals.amounts.get(id) ?? 0;
      const waits = needsApproval(totals.discountTotal, at.limit);
      await tx.adjustment.create({
        data: {
          id,
          billId,
          roundItemId,
          kind: adjustment.kind,
          value: adjustment.value,
          amount: waits ? 0 : amount,
          reason: adjustment.reason,
          status: waits ? "pending_approval" : "applied",
          requestedById: ownerId,
          requestedAt: ago(adjustment.at),
        },
      });
      added.adjustments += 1;
      if (!waits) {
        applied.push(candidate);
        continue;
      }
      const kind = adjustment.kind === "comp" ? "comp" : "discount";
      for (const holder of await holdersOf(tx, "billing.adjustment.approve")) {
        await tx.notification.create({
          data: {
            recipientId: holder.id,
            kind: "discount_needs_approval",
            title: `${billLabel({ table: { label: bill.table }, tabName: null })}: ${etb(santim(amount))} ${kind} waits for approval`,
            body: `${await nameOf(tx, ownerId)}: ${adjustment.reason}`,
            href: `/floor/bills/${billId}`,
            entityType: "adjustment",
            entityId: id,
            createdAt: ago(adjustment.at),
          },
        });
        added.notifications += 1;
      }
    }
    if (!bill.split) return;

    // The parts (D3), with the applied amounts written back as `makeParts` does.
    const totals = billTotals(lines, applied);
    for (const adjustment of applied) {
      await tx.adjustment.update({
        where: { id: adjustment.id },
        data: { amount: totals.amounts.get(adjustment.id) ?? 0 },
      });
    }
    const parts = partsOf(bill.split, lines, totals);
    const partIds: string[] = [];
    for (const [i, part] of parts.entries()) {
      const id = generateId();
      await tx.billPart.create({
        data: {
          id,
          billId,
          index: i + 1,
          mode: bill.split.mode,
          amountDue: part.amountDue,
          ...(part.lines && { lines: { create: part.lines } }),
        },
      });
      partIds.push(id);
      added.parts += 1;
    }

    // Payments (D4, D8, D10): a part moves due → paid with one payment of
    // its amount; the last one closes the bill, which frees its table.
    for (const [index, payment] of Object.entries(bill.paid ?? {})) {
      const partId = partIds[Number(index) - 1]!;
      const amountDue = parts[Number(index) - 1]!.amountDue;
      const paidAt = ago(payment.at);
      await tx.billPart.update({
        where: { id: partId },
        data: { status: "paid", paidAt, version: { increment: 1 } },
      });
      await tx.payment.create({
        data: {
          id: generateId(),
          billPartId: partId,
          ...(await paymentRow(tx, payment, { partId, amountDue, ownerId, cashier: at.cashier })),
          amount: amountDue,
          businessDayId: at.dayId,
          at: paidAt,
        },
      });
      added.payments += 1;
    }
    if (bill.paid && Object.keys(bill.paid).length === parts.length) {
      const last = Math.min(...Object.values(bill.paid).map((payment) => payment.at));
      await tx.bill.update({
        where: { id: billId },
        data: { status: "paid", closedAt: ago(last), version: { increment: 1 } },
      });
    }
  }

  /** What a payment records besides its part, amount and day. */
  async function paymentRow(
    tx: Tx,
    payment: DemoPayment,
    at: { partId: string; amountDue: number; ownerId: string; cashier: string },
  ): Promise<{
    method: PaymentMethod;
    entry: "counter" | "gateway" | "manual";
    tip: number;
    reference: string | null;
    manualReason: string | null;
    chargeId: string | null;
    takenById: string;
  }> {
    switch (payment.kind) {
      case "cash":
        return {
          method: "cash",
          entry: "counter",
          tip: payment.tip,
          reference: null,
          manualReason: null,
          chargeId: null,
          takenById: at.cashier,
        };
      case "manual":
        return {
          method: payment.method,
          entry: "manual",
          tip: 0,
          reference: payment.reference,
          manualReason: payment.reason,
          chargeId: null,
          takenById: at.cashier,
        };
      case "gateway": {
        // A charge for the part plus the tip, settled by the server (D8):
        // the payment's reference is the provider's.
        const chargeId = generateId();
        const txRef = `FLDEMO${chargeId.replace(/-/g, "").slice(-14).toUpperCase()}`;
        const providerRef = `SIM-DEMO-${txRef.slice(-8)}`;
        const startedAt = ago(payment.at + 1);
        await tx.gatewayCharge.create({
          data: {
            id: chargeId,
            provider: "simulated",
            method: payment.method,
            billPartId: at.partId,
            amount: at.amountDue + payment.tip,
            tip: payment.tip,
            phoneMasked: payment.phoneMasked,
            txRef,
            providerRef,
            status: "succeeded",
            requestedById: at.ownerId,
            createdAt: startedAt,
            expiresAt: new Date(startedAt.getTime() + 90_000),
            settledAt: ago(payment.at),
            lastCheckedAt: ago(payment.at),
          },
        });
        added.charges += 1;
        return {
          method: payment.method,
          entry: "gateway",
          tip: payment.tip,
          reference: providerRef,
          manualReason: null,
          chargeId,
          takenById: at.ownerId,
        };
      }
    }
  }

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-payments'))`;

      for (const method of DEMO_PROVIDER_METHODS) {
        const { count } = await tx.paymentMethodProvider.createMany({
          data: [{ method, provider: "simulated" }],
          skipDuplicates: true,
        });
        added.providers += count;
      }

      const day = await tx.businessDay.findFirst({
        where: { status: "open", openedBy: { email: STAFF_EMAIL.C1 } },
        select: { id: true },
      });
      if (!day) return;

      const staff = new Map<StaffKey, string>();
      for (const [key, email] of Object.entries(STAFF_EMAIL) as [StaffKey, string][]) {
        const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
        if (!user) throw new Error(`Demo account ${email} is missing: run seedDemoService first`);
        staff.set(key, user.id);
      }
      const cashier = staff.get("C1")!;
      const settings = await tx.venueSettings.findUnique({
        where: { id: 1 },
        select: { discountLimit: true },
      });
      const limit = settings?.discountLimit ?? DEFAULT_DISCOUNT_LIMIT;

      for (const bill of DEMO_PAYMENT_BILLS) {
        const table = await tx.diningTable.findFirst({
          where: { label: bill.table, removedAt: null },
          select: { id: true },
        });
        if (!table) throw new Error(`Demo table ${bill.table} is missing: run seedDemoData first`);
        // Matched on the table: any bill on it today, whatever became of it, is left alone.
        if (await tx.bill.findFirst({ where: { tableId: table.id, businessDayId: day.id } })) {
          continue;
        }
        await addBill(tx, bill, { dayId: day.id, tableId: table.id, staff, cashier, limit });
      }
    },
    { timeout: 60_000 },
  );

  return added;
}

/** The bill's parts, as `splitBill` and `getBillPayment` make them (EPIC-04/D3). */
function partsOf(
  split: NonNullable<DemoPaymentBill["split"]>,
  lines: readonly { id: string; quantity: number }[],
  totals: ReturnType<typeof billTotals>,
): { amountDue: number; lines?: { roundItemId: string; quantity: number }[] }[] {
  switch (split.mode) {
    case "whole":
      return [{ amountDue: totals.total }];
    case "even":
      return splitEvenly(totals.total, split.parts).map((amountDue) => ({ amountDue }));
    case "by_item": {
      const result = splitByItem(
        lines.map((line) => ({
          id: line.id,
          quantity: line.quantity,
          net: totals.lineNet.get(line.id) ?? 0,
        })),
        totals.billDiscount,
        split.parts.map((part) =>
          part.map(([line, quantity]) => ({ roundItemId: lines[line]!.id, quantity })),
        ),
      );
      if (!result.ok) throw new Error("A demo by-item split leaves out or repeats a line");
      return result.amounts.map((amountDue, i) => ({ amountDue, lines: result.lines[i]! }));
    }
  }
}

async function serveOf(tx: Tx, [item, , serve = REGULAR_SERVE]: Line) {
  const found = await tx.menuServe.findFirst({
    where: { name: serve, item: { name: item } },
    select: { id: true, name: true, price: true, item: { select: { id: true, station: true } } },
  });
  if (!found) throw new Error(`Demo menu has no ${item} (${serve}): run seedDemoData first`);
  return found;
}

/** The day's next ticket number at `station` (DEC-0034), as round approval takes it. */
async function nextNumber(tx: Tx, businessDayId: string, station: Station): Promise<number> {
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "TicketCounter" ("businessDayId", "station", "last")
    VALUES (${businessDayId}::uuid, ${station}::"Station", 1)
    ON CONFLICT ("businessDayId", "station")
    DO UPDATE SET "last" = "TicketCounter"."last" + 1
    RETURNING "last"`;
  return row!.last;
}

async function nameOf(tx: Tx, id: string): Promise<string> {
  return (await tx.user.findUniqueOrThrow({ where: { id }, select: { name: true } })).name;
}
