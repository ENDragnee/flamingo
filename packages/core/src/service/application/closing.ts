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
