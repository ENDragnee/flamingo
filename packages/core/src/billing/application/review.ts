import type { PaymentReviewEntry } from "@waldo/contracts";
import { conditionalUpdate, withTx, type Db, type Prisma, type Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { billLabel } from "../../service";
import { PAYMENT_SELECT, paymentView } from "./payment-view";
import { billChanged } from "./shared";

const REVIEW = "billing.payment.review";
const PAYMENT_NOT_FOUND: DomainError = { code: "not_found", message: "No such payment" };
const REVIEWED: DomainError = {
  code: "record_changed",
  message: "This payment was already reviewed",
};

/**
 * Manual payments and overpayments (EPIC-04/D10), and cards typed in with a
 * reason while a provider is set for Card (DEC-0043): the rows
 * `payment_needs_review` indexes.
 */
const LISTED = {
  billPartId: { not: null },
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
} as const satisfies Prisma.PaymentSelect;
type EntryRow = Prisma.PaymentGetPayload<{ select: typeof ENTRY_SELECT }>;

function entryOf(row: EntryRow): PaymentReviewEntry {
  const bill = row.billPart!.bill;
  return {
    payment: paymentView(row),
    bill: { id: bill.id, number: bill.number, label: billLabel(bill) || `Bill ${bill.number}` },
    flag: row.isOverpayment ? "overpayment" : "manual",
  };
}

/**
 * `GET /payments/review` (EPIC-04/D10, `billing.payment.review`): manual
 * payments and overpayments not yet reviewed, oldest first, with the bill,
 * the taker, the reference and the reason.
 */
export async function listPaymentReview(
  ctx: Ctx,
): Promise<Result<PaymentReviewEntry[], DomainError>> {
  ctx.access.assert(ctx.actor, REVIEW);
  const rows = await ctx.db.payment.findMany({
    where: { ...LISTED, reviewedAt: null },
    select: ENTRY_SELECT,
    orderBy: [{ at: "asc" }, { id: "asc" }],
  });
  return ok(rows.map(entryOf));
}

/**
 * `POST /payments/{id}/review` (D10): a conditional update setting
 * `reviewedAt` and `reviewedById` where `reviewedAt` is null, the only
 * change a payment ever takes (`payment_immutable`); the loser of two
 * reviews gets `record_changed`. Audited as `payment.reviewed`.
 */
export async function markPaymentReviewed(
  ctx: Ctx,
  paymentId: string,
): Promise<Result<PaymentReviewEntry, DomainError>> {
  ctx.access.assert(ctx.actor, REVIEW);
  if (!isUuid(paymentId)) return err(PAYMENT_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<PaymentReviewEntry, DomainError>> => {
    const now = ctx.clock.now();
    const reviewed = await conditionalUpdate(tx.payment, {
      where: { id: paymentId, reviewedAt: null, ...LISTED },
      data: { reviewedAt: now, reviewedById: ctx.actor.id },
      select: { id: true },
    });
    if (!reviewed.ok) return err((await isListed(tx, paymentId)) ? REVIEWED : PAYMENT_NOT_FOUND);

    const entry = entryOf(
      await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: ENTRY_SELECT }),
    );
    await ctx.audit.inTransaction(tx, {
      action: "payment.reviewed",
      target: {
        type: "payment",
        id: paymentId,
        label: `${entry.bill.label} ${entry.flag === "manual" ? "manual payment" : "overpayment"}`,
      },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { reviewedAt: null },
      after: {
        billId: entry.bill.id,
        flag: entry.flag,
        method: entry.payment.method,
        amount: entry.payment.amount,
        reference: entry.payment.reference,
        reviewedAt: now.toISOString(),
      },
      request: ctx.request,
    });
    billChanged(ctx, entry.bill.id);
    return ok(entry);
  });
}

async function isListed(db: Db | Tx, id: string): Promise<boolean> {
  return (await db.payment.count({ where: { id, ...LISTED } })) > 0;
}
