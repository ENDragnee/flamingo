import { conditionalUpdate, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/**
 * The queries of closing an empty bill (EPIC-05/D9, "Left without
 * ordering"): what is on it, and the void itself.
 */

/** How many of the bill's rounds are not drafts, and how many lines its draft holds. */
export async function roundsOnBill(
  tx: Tx,
  billId: string,
): Promise<{ sent: number; draftLines: number }> {
  const sent = await tx.round.count({ where: { billId, status: { not: "draft" } } });
  const draftLines = await tx.roundItem.count({ where: { round: { billId, status: "draft" } } });
  return { sent, draftLines };
}

/**
 * `open → voided` with the reason, who and `closedAt`, only while the bill
 * is open (`bill_voided_by`, `bill_void_reason`).
 */
export function markEmptyBillVoided(
  tx: Tx,
  id: string,
  voided: { voidedById: string; voidReason: string; closedAt: Date },
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.bill, {
    where: { id, status: "open" },
    data: { ...voided, status: "voided", version: { increment: 1 } },
    select: { id: true },
  });
}
