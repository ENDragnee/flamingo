import type { ApprovalQueueEntry, RejectRound, RoundView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { conditionalUpdate, withTx, type Tx } from "@waldo/db";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { notifier } from "../../staff";
import { billLabel } from "../domain/rules";
import { REJECT_REASON_TEXT, splitByStation, type Station } from "../domain/tickets";
import { ROUND_SELECT, roundView } from "./bill-view";
import { APPROVE, signals } from "./shared";

const ROUND_NOT_FOUND: DomainError = { code: "not_found", message: "No such round" };
const ALREADY_HANDLED: DomainError = {
  code: "record_changed",
  message: "This round was already handled",
};

const BILL_OF_ROUND = {
  id: true,
  number: true,
  tabName: true,
  businessDayId: true,
  table: { select: { label: true } },
  owner: { select: { id: true, name: true } },
} as const;

/**
 * Every round waiting for the cashier, oldest `sentAt` first, with its bill
 * (table or tab), owner, lines and subtotal (D8). Uses `Round(status, sentAt)`.
 */
export async function listApprovals(ctx: Ctx): Promise<ApprovalQueueEntry[]> {
  ctx.access.assert(ctx.actor, APPROVE);
  const rounds = await ctx.db.round.findMany({
    where: { status: "pending" },
    select: { ...ROUND_SELECT, bill: { select: BILL_OF_ROUND } },
    orderBy: [{ sentAt: "asc" }, { id: "asc" }],
  });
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
 * Signals `round.changed` on `cashier` and `floor`, and `ticket.changed` on
 * each station that got a ticket.
 */
export async function approveRound(ctx: Ctx, id: string): Promise<Result<RoundView, DomainError>> {
  ctx.access.assert(ctx.actor, APPROVE);
  if (!isUuid(id)) return err(ROUND_NOT_FOUND);
  const sent = signals(ctx);

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoundView, DomainError>> => {
    const now = ctx.clock.now();
    const approved = await conditionalUpdate(tx.round, {
      where: { id, status: "pending" },
      data: {
        status: "approved",
        decidedAt: now,
        decidedById: ctx.actor.id,
        version: { increment: 1 },
      },
    });
    if (!approved.ok) return err(await missingOr(tx, id));
    const { businessDayId } = await tx.bill.findUniqueOrThrow({
      where: { id: approved.value.billId },
      select: { businessDayId: true },
    });

    const lines = await tx.roundItem.findMany({
      where: { roundId: id },
      select: { id: true, station: true },
    });
    for (const { station, lineIds } of splitByStation(lines)) {
      const ticket = await tx.ticket.create({
        data: {
          id: newId(),
          roundId: id,
          businessDayId,
          station,
          number: await nextNumber(tx, businessDayId, station),
          approvedAt: now,
        },
        select: { id: true },
      });
      await tx.roundItem.updateMany({
        where: { id: { in: lineIds } },
        data: { ticketId: ticket.id },
      });
      sent.add([station], { type: "ticket.changed", id: ticket.id });
    }
    sent.add(["cashier", "floor"], { type: "round.changed", id });
    return ok(roundView(await tx.round.findUniqueOrThrow({ where: { id }, select: ROUND_SELECT })));
  });

  if (result.ok) sent.send();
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
  let ownerId = "";

  const result = await withTx(ctx.db, async (tx): Promise<Result<RoundView, DomainError>> => {
    const rejected = await conditionalUpdate(tx.round, {
      where: { id, status: "pending" },
      data: {
        status: "rejected",
        rejectReason: input.reason,
        rejectNote: note,
        decidedAt: ctx.clock.now(),
        decidedById: ctx.actor.id,
        version: { increment: 1 },
      },
    });
    if (!rejected.ok) return err(await missingOr(tx, id));
    const { seq, billId } = rejected.value;
    const bill = await tx.bill.findUniqueOrThrow({ where: { id: billId }, select: BILL_OF_ROUND });
    ownerId = bill.owner.id;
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
    return ok(roundView(await tx.round.findUniqueOrThrow({ where: { id }, select: ROUND_SELECT })));
  });

  if (result.ok) {
    const event = { type: "round.changed", id } as const;
    for (const topic of ["cashier", "floor", userTopic(ownerId)] as const) {
      ctx.events.add(topic, event);
    }
    notices.signal();
  }
  return result;
}

/** Why a conditional update on a pending round changed nothing. */
async function missingOr(tx: Tx, id: string): Promise<DomainError> {
  return (await tx.round.count({ where: { id } })) === 0 ? ROUND_NOT_FOUND : ALREADY_HANDLED;
}

/**
 * The day's next ticket number at `station` (DEC-0034): one upsert on the
 * `(businessDayId, station)` counter, whose row lock serializes approvals
 * and rolls back with a failed one, so numbers have no gaps.
 */
async function nextNumber(tx: Tx, businessDayId: string, station: Station): Promise<number> {
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "TicketCounter" ("businessDayId", "station", "last")
    VALUES (${businessDayId}::uuid, ${station}::"Station", 1)
    ON CONFLICT ("businessDayId", "station")
    DO UPDATE SET "last" = "TicketCounter"."last" + 1
    RETURNING "last"`;
  return row!.last;
}
