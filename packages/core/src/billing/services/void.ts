import type { BillPaymentView, VoidBill } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { endWithBill } from "../../lounge";
import { billLabel, stopBillWork } from "../../service";
import { notifier } from "../../staff";
import { withTx } from "../../transaction";
import { waitingAdjustments } from "../repositories/adjustments";
import { lockBill, markVoided, readBillPayment } from "../repositories/bills";
import { replaceParts } from "../repositories/parts";
import { countBillPayments } from "../repositories/payments";
import { billPaymentView } from "./payment-view";
import { BILL_NOT_FOUND, CHARGE_PENDING, locked } from "./shared";

const VOID = "billing.bill.void";

const HAS_PAYMENTS: DomainError = {
  code: "conflict",
  message: "This bill has a payment, so it cannot be voided",
  details: { reason: "bill_has_payments" },
};

/**
 * Voids an open bill with no payments, with a reason (EPIC-04/D6): admin
 * only (`billing.bill.void`). Under the bill's lock it refuses a bill with
 * any payment (`bill_has_payments`, spec "Void after a partial payment")
 * or a waiting charge (`charge_pending`). In the same transaction the
 * service module deletes the draft round, rejects a pending one ("Bill
 * voided") and cancels unfinished tickets; the bill's due parts move to
 * `replaced` and waiting adjustments' notifications are dismissed; then a
 * conditional update `open → voided` with `voidedById`, `voidReason` and
 * `closedAt`. The table is free, the bill drops out of revenue, and a
 * reservation seated on it is completed (`lounge.endWithBill`, EPIC-05/D9).
 * Audited as `bill.voided`; signals `bill.changed`, on the owner's own topic
 * too, and `round.changed` and `ticket.changed` for what it stopped.
 */
export async function voidBill(
  ctx: Ctx,
  billId: string,
  input: VoidBill,
): Promise<Result<BillPaymentView, DomainError>> {
  ctx.access.assert(ctx.actor, VOID);
  if (!isUuid(billId)) return err(BILL_NOT_FOUND);
  const notices = notifier(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const row = await lockBill(tx, billId);
    if (!row) return err(BILL_NOT_FOUND);
    if (row.status !== "open") return err(locked("closed"));
    const bill = await readBillPayment(tx, billId);
    const payments = await countBillPayments(tx, billId);
    if (payments > 0) return err(HAS_PAYMENTS);
    if (bill.parts.some((part) => part.charges.length > 0)) return err(CHARGE_PENDING);

    const stopped = await stopBillWork(ctx, tx, billId);
    await replaceParts(tx, billId);
    const waiting = await waitingAdjustments(tx, billId);
    for (const { id } of waiting) {
      await notices.dismiss(tx, {
        kind: "discount_needs_approval",
        entityType: "adjustment",
        entityId: id,
      });
    }
    const voided = await markVoided(tx, billId, {
      voidedById: ctx.actor.id,
      voidReason: input.reason,
      closedAt: ctx.clock.now(),
    });
    if (!voided.ok) return voided;
    // A reservation seated on the bill is completed with it (EPIC-05/D9).
    await endWithBill(ctx, tx, billId);

    await ctx.audit.inTransaction(tx, {
      action: "bill.voided",
      target: { type: "bill", id: billId, label: billLabel(bill) },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { status: "open" },
      after: {
        status: "voided",
        reason: input.reason,
        roundsRejected: stopped.rejectedRoundIds.length,
        ticketsCancelled: stopped.cancelledTickets.length,
      },
      request: ctx.request,
    });

    const added = new Set<string>();
    const add = (
      topic: Parameters<Ctx["events"]["add"]>[0],
      event: Parameters<Ctx["events"]["add"]>[1],
    ) => {
      const key = `${topic} ${event.type} ${event.id}`;
      if (added.has(key)) return;
      added.add(key);
      ctx.events.add(topic, event);
    };
    for (const topic of ["floor", "cashier", userTopic(row.ownerId)] as const)
      add(topic, { type: "bill.changed", id: billId });
    for (const id of stopped.rejectedRoundIds) {
      for (const topic of ["cashier", "floor"] as const) add(topic, { type: "round.changed", id });
    }
    for (const ticket of stopped.cancelledTickets) {
      for (const topic of [ticket.station, "floor"] as const) {
        add(topic, { type: "ticket.changed", id: ticket.id });
      }
    }
    return ok(billPaymentView(await readBillPayment(tx, billId)));
  });
  if (result.ok) await notices.cleared();
  return result;
}
