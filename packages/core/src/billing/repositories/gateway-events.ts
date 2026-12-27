import type { PaymentProvider as ProviderName } from "@waldo/contracts";
import type { Db, Prisma, Tx } from "@waldo/db";
import { newId } from "@waldo/shared";

/**
 * Stores the marker of a verified success that waits for a business day to
 * open (EPIC-04/D9), once per charge: it keeps the charge on the sweep's list.
 */
export async function insertSettleMarker(
  tx: Tx,
  charge: { id: string; provider: ProviderName },
  providerReference: string | null,
  receivedAt: Date,
): Promise<void> {
  await tx.gatewayEvent.createMany({
    data: {
      id: newId(),
      provider: charge.provider,
      eventKey: `settle:${charge.id}`,
      chargeId: charge.id,
      payload: { reason: "day_not_open", providerReference },
      receivedAt,
    },
    skipDuplicates: true,
  });
}

/**
 * Stores a webhook's event unless `(provider, eventKey)` is stored already;
 * how many rows it wrote (0 for a replay).
 */
export async function insertWebhookEvent(
  db: Db | Tx,
  event: {
    provider: ProviderName;
    eventKey: string;
    chargeId: string | null;
    payload: Prisma.InputJsonValue;
    receivedAt: Date;
    /** For an event with nothing to settle: processed as it is stored, and why. */
    processed?: { processedAt: Date; error: string };
  },
): Promise<number> {
  const { count } = await db.gatewayEvent.createMany({
    data: {
      id: newId(),
      provider: event.provider,
      eventKey: event.eventKey,
      chargeId: event.chargeId,
      payload: event.payload,
      receivedAt: event.receivedAt,
      ...(event.processed && {
        processedAt: event.processed.processedAt,
        error: event.processed.error,
      }),
    },
    skipDuplicates: true,
  });
  return count;
}

/** Marks the charge's stored events processed; `clearError` also clears their error. */
export async function markEventsProcessed(
  db: Db | Tx,
  chargeId: string,
  processedAt: Date,
  { clearError }: { clearError: boolean },
): Promise<void> {
  await db.gatewayEvent.updateMany({
    where: { chargeId, processedAt: null },
    data: clearError ? { processedAt, error: null } : { processedAt },
  });
}
