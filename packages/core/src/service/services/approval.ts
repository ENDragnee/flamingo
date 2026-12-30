import type { ApprovalQueueEntry, RejectRound, RoundView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { notifier } from "../../staff";
import { withTx } from "../../transaction";
import { billLabel } from "../domain/rules";
import { REJECT_REASON_TEXT, splitByStation } from "../domain/tickets";
import { findBillDayAndOwner, findBillOfRound } from "../repositories/bills";
import {
  assignTicket,
  findRoundRow,
  markApproved,
  markRejected,
  pendingRoundsWithBill,
  roundExists,
  roundLines,
} from "../repositories/rounds";
import { insertTicket, nextTicketNumber } from "../repositories/tickets";
import { roundView } from "./bill-view";
import { APPROVE, signals } from "./shared";

const ROUND_NOT_FOUND: DomainError = { code: "not_found", message: "No such round" };
const ALREADY_HANDLED: DomainError = {
  code: "record_changed",
  message: "This round was already handled",
};

/**
 * Every round waiting for the cashier, oldest `sentAt` first, with its bill
 * (table or tab), owner, lines and subtotal (D8). Uses `Round(status, sentAt)`.
 */
export async function listApprovals(ctx: Ctx): Promise<ApprovalQueueEntry[]> {
  ctx.access.assert(ctx.actor, APPROVE);
  const rounds = await pendingRoundsWithBill(ctx.db);
  return rounds.map(({ bill, ...round }) => ({
    round: roundView(round),
    bill: { id: bill.id, number: bill.number, label: billLabel(bill) },
    owner: bill.owner,
  }));
}

/**
 * Approves a pending round and makes its tickets in one transaction (D5):
 * the conditional update `pending → approved` comes first (the loser of two
 * cashiers gets "This round was already handled"), so the
 * `ticket_needs_approved_round` trigger lets its inserts through. Then, per
 * station with lines, the day's next number (DEC-0034), the ticket, and the
 * lines' `ticketId`. Not audited: the round records who decided and when.
 * Signals `round.changed` on `cashier`, `floor` and the owner's own topic (a
 * bartender does not hear `floor`), and `ticket.changed` on each station that
 * got a ticket.
 */
export async function approveRound(ctx: Ctx, id: string): Promise<Result<RoundView, DomainError>> {
  ctx.access.assert(ctx.actor, APPROVE);
  if (!isUuid(id)) return err(ROUND_NOT_FOUND);
  const sent = signals(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoundView, DomainError>> => {
    const now = ctx.clock.now();
    const approved = await markApproved(tx, id, now, ctx.actor.id);
    if (!approved.ok) return err(await missingOr(tx, id));
    const { businessDayId, ownerId } = await findBillDayAndOwner(tx, approved.value.billId);

    const lines = await roundLines(tx, id);
    for (const { station, lineIds } of splitByStation(lines)) {
      const number = await nextTicketNumber(tx, businessDayId, station);
      const ticket = await insertTicket(tx, {
        roundId: id,
        businessDayId,
        station,
        number,
        approvedAt: now,
      });
      await assignTicket(tx, lineIds, ticket.id);
      sent.add([station], { type: "ticket.changed", id: ticket.id });
    }
    sent.add(["cashier", "floor", userTopic(ownerId)], { type: "round.changed", id });
    return ok(roundView(await findRoundRow(tx, id)));
  });
  return result;
}

/**
 * Rejects a pending round with a reason (D5): `pending → rejected`. "Other"
 * needs a note (the contract says so first; `round_reject_note` holds it).
 * Audited as `round.rejected`; the owner gets a `round_rejected`
 * notification. Signals `round.changed` on `cashier`, `floor` and the
 * owner's own topic.
 */
export async function rejectRound(
  ctx: Ctx,
  id: string,
  input: RejectRound,
): Promise<Result<RoundView, DomainError>> {
  ctx.access.assert(ctx.actor, APPROVE);
  if (!isUuid(id)) return err(ROUND_NOT_FOUND);
  const note = input.note ? input.note : null;
  if (input.reason === "other" && note === null) {
    return err({
      code: "validation",
      message: "Some fields are not valid",
      fields: [{ field: "note", messages: ["Say what is wrong"] }],
    });
  }
  const notices = notifier(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoundView, DomainError>> => {
    const rejected = await markRejected(tx, id, {
      rejectReason: input.reason,
      rejectNote: note,
      decidedAt: ctx.clock.now(),
      decidedById: ctx.actor.id,
    });
    if (!rejected.ok) return err(await missingOr(tx, id));
    const { seq, billId } = rejected.value;
    const bill = await findBillOfRound(tx, billId);
    const ownerId = bill.owner.id;
    const label = billLabel(bill);
    const reason = REJECT_REASON_TEXT[input.reason];

    await ctx.audit.inTransaction(tx, {
      action: "round.rejected",
      target: { type: "round", id, label: `${label} round ${seq}` },
      actor: { id: ctx.actor.id, label: ctx.actor.name },
      before: { status: "pending" },
      after: { status: "rejected", reason: input.reason, note },
      request: ctx.request,
    });
    await notices.notify(tx, {
      recipientId: ownerId,
      kind: "round_rejected",
      title: `${label}: round ${seq} was sent back`,
      body: note === null ? reason : `${reason}: ${note}`,
      href: `/floor/bills/${bill.id}`,
      entityType: "round",
      entityId: id,
    });
    const event = { type: "round.changed", id } as const;
    for (const topic of ["cashier", "floor", userTopic(ownerId)] as const) {
      ctx.events.add(topic, event);
    }
    return ok(roundView(await findRoundRow(tx, id)));
  });
  if (result.ok) await notices.cleared();
  return result;
}

/** Why a conditional update on a pending round changed nothing. */
async function missingOr(tx: Tx, id: string): Promise<DomainError> {
  return (await roundExists(tx, id)) ? ALREADY_HANDLED : ROUND_NOT_FOUND;
}
