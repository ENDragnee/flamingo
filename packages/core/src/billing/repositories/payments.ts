import type { PaymentEntry, PaymentMethod } from "@waldo/contracts";
import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";

const person = { select: { id: true, name: true } } as const;

export const PAYMENT_SELECT = {
  id: true,
  method: true,
  entry: true,
  amount: true,
  tip: true,
  reference: true,
  manualReason: true,
  isOverpayment: true,
  at: true,
  takenBy: person,
  reviewedAt: true,
  reviewedBy: person,
} as const satisfies Prisma.PaymentSelect;
export type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

/** A payment of a part, as `payPart` records it. */
export async function insertPayment(
  tx: Tx,
  payment: {
    id: string;
    billPartId: string;
    method: PaymentMethod;
    entry: PaymentEntry;
    amount: number;
    tip: number;
    reference: string | null;
    manualReason: string | null;
    chargeId: string | null;
    takenById: string;
    businessDayId: string;
    at: Date;
  },
): Promise<void> {
  await tx.payment.create({
    data: {
      id: payment.id,
      billPartId: payment.billPartId,
      method: payment.method,
      entry: payment.entry,
      amount: payment.amount,
      tip: payment.tip,
      reference: payment.reference,
      manualReason: payment.manualReason,
      chargeId: payment.chargeId,
      takenById: payment.takenById,
      businessDayId: payment.businessDayId,
      at: payment.at,
    },
  });
}

/** A late gateway success on a part that no longer takes it (EPIC-04/D9). */
export async function insertOverpayment(
  tx: Tx,
  payment: {
    id: string;
    billPartId: string;
    method: PaymentMethod;
    amount: number;
    tip: number;
    reference: string;
    chargeId: string;
    takenById: string;
    businessDayId: string;
    at: Date;
  },
): Promise<void> {
  await tx.payment.create({
    data: {
      id: payment.id,
      billPartId: payment.billPartId,
      method: payment.method,
      entry: "gateway",
      amount: payment.amount,
      tip: payment.tip,
      reference: payment.reference,
      isOverpayment: true,
      chargeId: payment.chargeId,
      takenById: payment.takenById,
      businessDayId: payment.businessDayId,
      at: payment.at,
    },
  });
}

/**
 * A folio payment (EPIC-06/D17): typed, or a gateway charge's success. No
 * tip, and no bill part (`payment_one_target`). With `isOverpayment` it is a
 * late success the folio no longer takes, and gets no folio line.
 */
export async function insertFolioPayment(
  tx: Tx,
  payment: {
    id: string;
    folioId: string;
    method: PaymentMethod;
    entry: PaymentEntry;
    amount: number;
    reference: string | null;
    manualReason: string | null;
    chargeId: string | null;
    isOverpayment: boolean;
    takenById: string;
    businessDayId: string;
    at: Date;
  },
): Promise<void> {
  await tx.payment.create({
    data: {
      id: payment.id,
      folioId: payment.folioId,
      method: payment.method,
      entry: payment.entry,
      amount: payment.amount,
      tip: 0,
      reference: payment.reference,
      manualReason: payment.manualReason,
      isOverpayment: payment.isOverpayment,
      chargeId: payment.chargeId,
      takenById: payment.takenById,
      businessDayId: payment.businessDayId,
      at: payment.at,
    },
  });
}

/** How many payments the bill's parts have. */
export function countBillPayments(tx: Tx, billId: string): Promise<number> {
  return tx.payment.count({ where: { billPart: { billId } } });
}

/**
 * Manual payments and overpayments (EPIC-04/D10), and cards typed in with a
 * reason while a provider is set for Card (DEC-0043): the rows
 * `payment_needs_review` indexes, on a bill part or a folio (EPIC-06/D17).
 */
const LISTED = {
  OR: [{ entry: "manual" }, { isOverpayment: true }, { entry: "pos", manualReason: { not: null } }],
} as const satisfies Prisma.PaymentWhereInput;

const ENTRY_SELECT = {
  ...PAYMENT_SELECT,
  billPart: {
    select: {
      bill: {
        select: { id: true, number: true, tabName: true, table: { select: { label: true } } },
      },
    },
  },
  folio: {
    select: {
      id: true,
      bookingId: true,
      booking: {
        select: {
          guest: { select: { fullName: true } },
          room: { select: { number: true } },
        },
      },
    },
  },
} as const satisfies Prisma.PaymentSelect;
export type EntryRow = Prisma.PaymentGetPayload<{ select: typeof ENTRY_SELECT }>;

/** The listed payments not yet reviewed, oldest first. */
export function unreviewedEntries(db: Db | Tx): Promise<EntryRow[]> {
  return db.payment.findMany({
    where: { ...LISTED, reviewedAt: null },
    select: ENTRY_SELECT,
    orderBy: [{ at: "asc" }, { id: "asc" }],
  });
}

/** Marks a listed payment reviewed while it is not yet; `RECORD_CHANGED` otherwise. */
export function markReviewed(tx: Tx, id: string, reviewedAt: Date, reviewedById: string) {
  return conditionalUpdate(tx.payment, {
    where: { id, reviewedAt: null, ...LISTED },
    data: { reviewedAt, reviewedById },
    select: { id: true },
  });
}

export function readEntry(tx: Tx, id: string): Promise<EntryRow> {
  return tx.payment.findUniqueOrThrow({ where: { id }, select: ENTRY_SELECT });
}

/** Whether the payment is one the review lists. */
export async function isListed(db: Db | Tx, id: string): Promise<boolean> {
  return (await db.payment.count({ where: { id, ...LISTED } })) > 0;
}
