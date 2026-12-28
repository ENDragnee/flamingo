import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import { newId, type Result } from "@waldo/shared";

/** The bill a part is on, or `null`. */
export function billOfPart(db: Db | Tx, partId: string): Promise<{ billId: string } | null> {
  return db.billPart.findUnique({ where: { id: partId }, select: { billId: true } });
}

export function readAmountDue(tx: Tx, partId: string): Promise<{ amountDue: number }> {
  return tx.billPart.findUniqueOrThrow({ where: { id: partId }, select: { amountDue: true } });
}

/** What settling a charge needs of its part. */
export async function readPartToSettle(tx: Tx, partId: string) {
  return tx.billPart.findUniqueOrThrow({
    where: { id: partId },
    select: { id: true, index: true, status: true, amountDue: true, billId: true },
  });
}

/** Moves the part `due → paid`; `RECORD_CHANGED` when it is no longer due. */
export function markPartPaid(
  tx: Tx,
  partId: string,
  paidAt: Date,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.billPart, {
    where: { id: partId, status: "due" },
    data: { status: "paid", paidAt, version: { increment: 1 } },
  });
}

/** How many of the bill's parts are still due. */
export function countDueParts(tx: Tx, billId: string): Promise<number> {
  return tx.billPart.count({ where: { billId, status: "due" } });
}

/** Inserts one part, with its lines for a by-item split. */
export async function insertPart(
  tx: Tx,
  part: {
    billId: string;
    index: number;
    mode: "whole" | "even" | "by_item";
    amountDue: number;
    lines?: { roundItemId: string; quantity: number }[];
  },
): Promise<void> {
  await tx.billPart.create({
    data: {
      id: newId(),
      billId: part.billId,
      index: part.index,
      mode: part.mode,
      amountDue: part.amountDue,
      ...(part.lines && { lines: { create: part.lines } }),
    },
  });
}

/**
 * Drops the bill's parts back to none (EPIC-04/D2, D3): its live parts move
 * to `replaced`. Only while none is paid; the callers check that.
 */
export async function replaceParts(tx: Tx, billId: string): Promise<number> {
  const { count } = await tx.billPart.updateMany({
    where: { billId, status: "due" },
    data: { status: "replaced", version: { increment: 1 } },
  });
  return count;
}
