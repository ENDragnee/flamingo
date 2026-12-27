import type { AdjustmentKind } from "@waldo/contracts";
import { conditionalUpdate, type Tx } from "@waldo/db";

/** The index that keeps one live adjustment on a line. */
const LIVE_PER_LINE = "adjustment_one_live_per_line";

export async function insertAdjustment(
  tx: Tx,
  adjustment: {
    id: string;
    billId: string;
    roundItemId: string | null;
    kind: AdjustmentKind;
    value: number;
    amount: number;
    reason: string;
    status: "pending_approval" | "applied";
    requestedById: string;
    requestedAt: Date;
  },
): Promise<void> {
  await tx.adjustment.create({
    data: {
      id: adjustment.id,
      billId: adjustment.billId,
      roundItemId: adjustment.roundItemId,
      kind: adjustment.kind,
      value: adjustment.value,
      amount: adjustment.amount,
      reason: adjustment.reason,
      status: adjustment.status,
      requestedById: adjustment.requestedById,
      requestedAt: adjustment.requestedAt,
    },
  });
}

/** The bill and kind of an adjustment to decide, or `null`. */
export async function findAdjustmentToDecide(tx: Tx, id: string) {
  return tx.adjustment.findUnique({ where: { id }, select: { billId: true, kind: true } });
}

/** What removing an adjustment needs of it, or `null`. */
export async function findAdjustmentToRemove(tx: Tx, id: string) {
  return tx.adjustment.findUnique({
    where: { id },
    select: { billId: true, kind: true, status: true, amount: true, reason: true },
  });
}

/**
 * Moves a waiting adjustment to `applied` or `declined`; the row as it is
 * now, or `RECORD_CHANGED` when it no longer waits.
 */
export function markDecided(
  tx: Tx,
  id: string,
  decided: { status: "applied" | "declined"; decidedById: string; decidedAt: Date },
) {
  return conditionalUpdate(tx.adjustment, {
    where: { id, status: "pending_approval" },
    data: {
      status: decided.status,
      decidedById: decided.decidedById,
      decidedAt: decided.decidedAt,
    },
  });
}

/** Moves an applied or waiting adjustment to `removed`; `RECORD_CHANGED` otherwise. */
export function markRemoved(tx: Tx, id: string) {
  return conditionalUpdate(tx.adjustment, {
    where: { id, status: { in: ["applied", "pending_approval"] } },
    data: { status: "removed" },
  });
}

/** Writes an adjustment's amount as worked out. */
export async function setAdjustmentAmount(tx: Tx, id: string, amount: number): Promise<void> {
  await tx.adjustment.update({ where: { id }, data: { amount } });
}

/** The bill's adjustments waiting for approval. */
export function waitingAdjustments(tx: Tx, billId: string): Promise<{ id: string }[]> {
  return tx.adjustment.findMany({
    where: { billId, status: "pending_approval" },
    select: { id: true },
  });
}

/** Whether `error` is the database refusing a second live adjustment on a line. */
export function isSecondOnLine(error: unknown): boolean {
  const known = error as { code?: unknown; meta?: unknown; message?: unknown } | null;
  return (
    typeof known === "object" &&
    known !== null &&
    known.code === "P2002" &&
    (JSON.stringify(known.meta ?? {}).includes(LIVE_PER_LINE) ||
      String(known.message).includes(LIVE_PER_LINE))
  );
}
