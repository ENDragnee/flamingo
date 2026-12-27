import type { BillPaymentView, SplitBill } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { splitByItem, splitEvenly } from "../domain/split";
import { lockBill, readBillPayment } from "../repositories/bills";
import { billPaymentView, billState, makeParts, type NewPart } from "./payment-view";
import {
  assertTaker,
  BILL_NOT_FOUND,
  billChanged,
  CHARGE_PENDING,
  locked,
  mayTake,
  NOT_OWNER,
} from "./shared";

export const PARTS_PAID: DomainError = {
  code: "conflict",
  message: "Part of this bill is paid, so its split can no longer change",
  details: { reason: "bill_paying" },
};

/**
 * Splits the bill (EPIC-04/D3): back to one `whole` part, evenly into 2 to
 * 20 parts (santim left over to part 1), or by item, every unit of every
 * line in exactly one part (`validation` listing the lines left out or
 * over-assigned, spec "Item left unassigned"). Under the bill's row lock,
 * for whoever may take payment on it (D1), on an unlocked bill (D2), only
 * while no part is paid (`bill_paying`) and no charge waits
 * (`charge_pending`). The old parts move to `replaced`. Signals
 * `bill.changed`.
 */
export async function splitBill(
  ctx: Ctx,
  billId: string,
  input: SplitBill,
): Promise<Result<BillPaymentView, DomainError>> {
  const taker = assertTaker(ctx);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const owner = await lockBill(tx, billId);
    if (!owner) return err(BILL_NOT_FOUND);
    if (!mayTake(ctx, taker, owner)) return err(NOT_OWNER);

    const bill = await readBillPayment(tx, billId);
    const state = billState(bill);
    if (state.lock !== null) return err(locked(state.lock));
    if (bill.parts.some((part) => part.status === "paid")) return err(PARTS_PAID);
    if (bill.parts.some((part) => part.charges.length > 0)) return err(CHARGE_PENDING);

    const { totals } = state;
    let parts: NewPart[];
    switch (input.mode) {
      case "whole":
        parts = [{ mode: "whole", amountDue: totals.total }];
        break;
      case "even":
        parts = splitEvenly(totals.total, input.parts).map((amountDue) => ({
          mode: "even",
          amountDue,
        }));
        break;
      case "by_item": {
        const split = splitByItem(
          state.lines.map((line) => ({
            id: line.id,
            quantity: line.quantity,
            net: totals.lineNet.get(line.id) ?? 0,
          })),
          totals.billDiscount,
          input.parts.map((part) => part.lines),
        );
        if (!split.ok) {
          const name = (id: string) =>
            state.lines.find((line) => line.id === id)?.itemName ?? "An item";
          const messages = [
            ...split.unassigned.map(
              (line) =>
                `${name(line.roundItemId)}: ${line.quantity - line.assigned} of ${line.quantity} in no part`,
            ),
            ...split.overAssigned.map(
              (line) =>
                `${name(line.roundItemId)}: ${line.assigned} in parts but ${line.quantity} on the bill`,
            ),
            ...(split.unknown.length > 0 ? ["Some items are not on this bill"] : []),
          ];
          return err({
            code: "validation",
            message: "Put every item in exactly one part",
            fields: [{ field: "parts", messages }],
            details: {
              unassigned: split.unassigned,
              overAssigned: split.overAssigned,
              unknown: split.unknown,
            },
          });
        }
        parts = split.amounts.map((amountDue, i) => ({
          mode: "by_item",
          amountDue,
          lines: split.lines[i]!,
        }));
        break;
      }
    }

    await makeParts(tx, billId, parts, state);
    billChanged(ctx, billId);
    return ok(billPaymentView(await readBillPayment(tx, billId)));
  });
}
