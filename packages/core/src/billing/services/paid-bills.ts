import {
  BAD_PAGE_CURSOR,
  PAID_BILLS_PAGE_SIZE,
  type PaidBillList,
  type PaidBillListQuery,
  type PaidBillView,
} from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { billLabel } from "../../service";
import { decodePaidBillCursor, encodePaidBillCursor } from "../domain/cursor";
import { paidBillPage, type PaidBillRow } from "../repositories/paid-bills";
import { TAKE_ANY } from "./shared";

const BAD_CURSOR: DomainError = {
  code: "validation",
  message: BAD_PAGE_CURSOR,
  fields: [{ field: "cursor", messages: [BAD_PAGE_CURSOR] }],
};

function paidBillView(bill: PaidBillRow): PaidBillView {
  const payments = bill.parts
    .flatMap((part) => part.payments)
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  return {
    id: bill.id,
    number: bill.number,
    kind: bill.kind,
    label: billLabel(bill),
    owner: bill.owner,
    paidAt: bill.closedAt!.toISOString(),
    paid: payments.reduce((sum, payment) => sum + payment.amount, 0),
    methods: [...new Set(payments.map((payment) => payment.method))],
  };
}

/**
 * `GET /paid-bills` (EPIC-04/D1, amendment; spec "Look up a payment"): every
 * day's paid bills, last paid first, 50 a page, for whoever may take payment
 * on any bill (`billing.payment.take-any`). `getBillPayment` opens one and
 * shows its references. Voided bills and folio payments are not in it. A
 * cursor this list did not give is `validation` on `cursor`.
 */
export async function listPaidBills(
  ctx: Ctx,
  query: PaidBillListQuery,
): Promise<Result<PaidBillList, DomainError>> {
  ctx.access.assert(ctx.actor, TAKE_ANY);
  const after = query.cursor === undefined ? undefined : decodePaidBillCursor(query.cursor);
  if (after === null) return err(BAD_CURSOR);

  const rows = await paidBillPage(ctx.db, { q: query.q, after, take: PAID_BILLS_PAGE_SIZE + 1 });
  const page = rows.slice(0, PAID_BILLS_PAGE_SIZE);
  const last = page.at(-1);
  return ok({
    bills: page.map(paidBillView),
    nextCursor:
      rows.length > PAID_BILLS_PAGE_SIZE && last
        ? encodePaidBillCursor({ at: last.closedAt!, id: last.id })
        : null,
  });
}
