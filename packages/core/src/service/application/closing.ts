import { conditionalUpdate, type Tx } from "@waldo/db";
import type { Ctx } from "../../context";

/**
 * Closes an open bill once it is paid (EPIC-04/D4): `open → paid` with
 * `closedAt`, inside the caller's transaction. A table is free when it has
 * no open bill (EPIC-03/D8), so this frees it with no other write. `billing`
 * calls it when the last part is paid (ARCH-003); it checks nothing else.
 * Answers false when the bill was not open.
 */
export async function closeBill(ctx: Pick<Ctx, "clock">, tx: Tx, id: string): Promise<boolean> {
  const closed = await conditionalUpdate(tx.bill, {
    where: { id, status: "open" },
    data: { status: "paid", closedAt: ctx.clock.now(), version: { increment: 1 } },
  });
  return closed.ok;
}

/**
 * Whether the bill's money is fixed (EPIC-04/D2): a part is paid or a
 * charge waits on one. Such a bill takes no new rounds.
 */
export async function isPaying(tx: Tx, billId: string): Promise<boolean> {
  if ((await tx.billPart.count({ where: { billId, status: "paid" } })) > 0) return true;
  return (await tx.gatewayCharge.count({ where: { status: "pending", billPart: { billId } } })) > 0;
}

/** What `stopBillWork` changed, for the caller's signals. */
export interface StoppedWork {
  /** Rounds that moved `pending → rejected`. */
  rejectedRoundIds: string[];
  /** Tickets that moved to `cancelled`, with their station. */
  cancelledTickets: { id: string; station: "bar" | "kitchen" }[];
}

/** Ticket states a voided bill cancels (EPIC-04/D6). */
const UNFINISHED = ["queued", "preparing", "on_hold", "ready"] as const;

/**
 * Stops everything still under way on a bill being voided (EPIC-04/D6),
 * inside the caller's transaction: the draft round is deleted (drafts have
 * no history, EPIC-03/D4), a pending round moves to `rejected` with reason
 * `other` and note "Bill voided", and unfinished tickets move to
 * `cancelled`. `billing` calls it before it voids the bill (ARCH-003).
 */
export async function stopBillWork(
  ctx: Pick<Ctx, "clock" | "actor">,
  tx: Tx,
  billId: string,
): Promise<StoppedWork> {
  await tx.round.deleteMany({ where: { billId, status: "draft" } });
  const rejected = await tx.round.updateManyAndReturn({
    where: { billId, status: "pending" },
    data: {
      status: "rejected",
      rejectReason: "other",
      rejectNote: "Bill voided",
      decidedAt: ctx.clock.now(),
      decidedById: ctx.actor.id,
      version: { increment: 1 },
    },
    select: { id: true },
  });
  const cancelled = await tx.ticket.updateManyAndReturn({
    where: { round: { billId }, status: { in: [...UNFINISHED] } },
    data: { status: "cancelled", version: { increment: 1 } },
    select: { id: true, station: true },
  });
  return {
    rejectedRoundIds: rejected.map((round) => round.id),
    cancelledTickets: cancelled,
  };
}
