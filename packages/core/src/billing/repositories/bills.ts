import { conditionalUpdate, type Db, type Prisma, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";
import { PAYMENT_SELECT } from "./payments";

/** Adjustments the bill shows and its totals may use. */
const LIVE_ADJUSTMENTS = ["pending_approval", "applied"] as const;
const LIVE_PARTS = ["due", "paid"] as const;

const person = { select: { id: true, name: true } } as const;

export const BILL_PAYMENT_SELECT = {
  id: true,
  number: true,
  kind: true,
  status: true,
  tabName: true,
  ownerId: true,
  version: true,
  table: { select: { label: true } },
  owner: person,
  rounds: {
    select: {
      status: true,
      items: {
        select: { id: true, itemName: true, unitPrice: true, quantity: true },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { seq: "asc" },
  },
  adjustments: {
    where: { status: { in: [...LIVE_ADJUSTMENTS] } },
    select: {
      id: true,
      kind: true,
      value: true,
      amount: true,
      roundItemId: true,
      reason: true,
      status: true,
      requestedAt: true,
      requestedBy: person,
      decidedAt: true,
      decidedBy: person,
    },
    // Ids are UUIDv7: the order they were asked for (EPIC-04/D5).
    orderBy: [{ requestedAt: "asc" }, { id: "asc" }],
  },
  parts: {
    where: { status: { in: [...LIVE_PARTS] } },
    select: {
      id: true,
      index: true,
      mode: true,
      amountDue: true,
      status: true,
      paidAt: true,
      version: true,
      lines: { select: { roundItemId: true, quantity: true }, orderBy: { roundItemId: "asc" } },
      payments: { select: PAYMENT_SELECT, orderBy: { at: "asc" } },
      charges: {
        where: { status: "pending" },
        select: { id: true, method: true, amount: true, expiresAt: true },
      },
    },
    orderBy: { index: "asc" },
  },
} as const satisfies Prisma.BillSelect;
export type BillPaymentRow = Prisma.BillGetPayload<{ select: typeof BILL_PAYMENT_SELECT }>;

export interface LockedBill {
  id: string;
  ownerId: string;
  status: "open" | "paid" | "voided";
  businessDayId: string;
}

/**
 * Locks the bill's row for the rest of the transaction (EPIC-04/D2), so a
 * round sent, a part paid or a split made on one bill run one at a time.
 * Taking it again in the same transaction is harmless.
 */
export async function lockBill(tx: Tx, id: string): Promise<LockedBill | undefined> {
  const [bill] = await tx.$queryRaw<LockedBill[]>`
    SELECT id::text AS id, "ownerId"::text AS "ownerId", status::text AS status,
           "businessDayId"::text AS "businessDayId"
    FROM "Bill" WHERE id = ${id}::uuid FOR UPDATE`;
  return bill;
}

/** The bill's payment row, or `null`. */
export function findBillPayment(db: Db | Tx, id: string): Promise<BillPaymentRow | null> {
  return db.bill.findUnique({ where: { id }, select: BILL_PAYMENT_SELECT });
}

export async function readBillPayment(db: Db | Tx, id: string): Promise<BillPaymentRow> {
  return db.bill.findUniqueOrThrow({ where: { id }, select: BILL_PAYMENT_SELECT });
}

/** What a bill's label is made of. */
export async function readBillLabel(tx: Tx, id: string) {
  return tx.bill.findUniqueOrThrow({
    where: { id },
    select: { id: true, number: true, tabName: true, table: { select: { label: true } } },
  });
}

/** Voids the bill while it is still open; `RECORD_CHANGED` when it no longer is. */
export function markVoided(
  tx: Tx,
  id: string,
  voided: { voidedById: string; voidReason: string; closedAt: Date },
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.bill, {
    where: { id, status: "open" },
    data: {
      status: "voided",
      voidedById: voided.voidedById,
      voidReason: voided.voidReason,
      closedAt: voided.closedAt,
      version: { increment: 1 },
    },
  });
}
