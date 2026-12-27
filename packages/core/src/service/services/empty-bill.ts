import type { Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { lockBill, replaceDueParts } from "../repositories/bills";
import { markEmptyBillVoided, roundsOnBill } from "../repositories/empty-bills";
import { deleteDraftRounds } from "../repositories/rounds";
import { BILL_NOT_FOUND, signals } from "./shared";

/** The reason an empty bill is voided with (EPIC-05/D9). */
export const LEFT_WITHOUT_ORDERING = "Left without ordering";

const HAS_ROUNDS: DomainError = {
  code: "conflict",
  message: "This bill has an order on it, so it cannot be closed as left without ordering",
  details: { reason: "bill_has_rounds" },
};
const NOT_OPEN: DomainError = { code: "record_changed", message: "This bill is already closed" };

/**
 * Closes an open bill nothing was ordered on (EPIC-05/D9, "Left without
 * ordering"), inside the caller's transaction and under the bill's lock: it
 * refuses with `bill_has_rounds` when a round was sent or the draft holds a
 * line, deletes the empty draft (drafts have no history, EPIC-03/D4), drops
 * due parts, and moves the bill `open → voided` with `voidReason = "Left
 * without ordering"`, `voidedById` and `closedAt`. The table is free and the
 * day can close (DEC-0008). `lounge` calls it; it checks no permission and
 * writes no audit entry, which the caller does. Signals `bill.changed` on
 * `floor` and `cashier`. A bill that is no longer open answers
 * `record_changed`.
 */
export async function closeEmptyBill(
  ctx: Pick<Ctx, "clock" | "actor" | "events">,
  tx: Tx,
  billId: string,
): Promise<Result<void, DomainError>> {
  const bill = await lockBill(tx, billId);
  if (!bill) return err(BILL_NOT_FOUND);
  if (bill.status !== "open") return err(NOT_OPEN);
  const { sent, draftLines } = await roundsOnBill(tx, billId);
  if (sent > 0 || draftLines > 0) return err(HAS_ROUNDS);

  await deleteDraftRounds(tx, billId);
  await replaceDueParts(tx, billId);
  const voided = await markEmptyBillVoided(tx, billId, {
    voidedById: ctx.actor.id,
    voidReason: LEFT_WITHOUT_ORDERING,
    closedAt: ctx.clock.now(),
  });
  if (!voided.ok) return voided;
  signals(ctx).add(["floor", "cashier"], { type: "bill.changed", id: billId });
  return ok(undefined);
}
