import { withTx } from "@waldo/db";
import type { GatewayCtx } from "./gateway";
import { refreshCharge, type SettleOutcome } from "./settle";

/** A pending charge with no news for this long is verified by the sweep (D8). */
export const NO_NEWS_MS = 20_000;
/** Charges one run checks at most; the next minute takes the rest. */
const BATCH = 50;

/**
 * The `charges-sweep` job, every minute (EPIC-04/D8, ARCH-006 §6). Under an
 * advisory lock it picks and claims (`lastCheckedAt`) the charges to check,
 * so an overlapping run does nothing (`ran: false`) and the polling skips
 * them; then it verifies each with its provider, outside any transaction:
 *
 * - pending charges with no news for 20 s, and those past `expiresAt`,
 *   which expire when the provider has no final answer;
 * - cancelled and expired charges, and those that failed because the
 *   provider could not be reached, while their provider may still take the
 *   money (`checkoutOpenMinutes`), so a late success is found (D9);
 * - charges with a stored event not yet processed: a webhook that could not
 *   be verified, or a success that waited for a business day to open (D9).
 */
export async function sweepCharges(ctx: GatewayCtx): Promise<Record<string, unknown>> {
  const now = ctx.clock.now();
  const quiet = new Date(now.getTime() - NO_NEWS_MS);
  const notChecked = {
    OR: [{ lastCheckedAt: null, createdAt: { lte: quiet } }, { lastCheckedAt: { lte: quiet } }],
  };
  // The longest a provider stays open; each charge is then held to its own.
  const providers = (["chapa", "yagoutpay", "simulated"] as const).flatMap((name) => {
    const provider = ctx.payments.registry.get(name);
    return provider ? [[name, provider.checkoutOpenMinutes] as const] : [];
  });
  const openMinutes = new Map<string, number>(providers);
  const longest = Math.max(0, ...openMinutes.values());

  const claimed = await withTx(ctx.db, async (tx) => {
    const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:charges-sweep')) AS locked`;
    if (!lock?.locked) return null;
    const candidates = await tx.gatewayCharge.findMany({
      where: {
        billPartId: { not: null },
        OR: [
          { status: "pending", ...notChecked },
          { status: "pending", expiresAt: { lte: now } },
          {
            AND: [
              notChecked,
              { createdAt: { gte: new Date(now.getTime() - longest * 60_000) } },
              { payment: null },
              {
                OR: [
                  { status: { in: ["cancelled", "expired"] } },
                  { status: "failed", failureReason: "provider_unavailable" },
                ],
              },
            ],
          },
          {
            AND: [
              notChecked,
              { status: { not: "succeeded" } },
              { events: { some: { processedAt: null } } },
            ],
          },
        ],
      },
      select: {
        id: true,
        provider: true,
        status: true,
        createdAt: true,
        events: { where: { processedAt: null }, select: { id: true }, take: 1 },
      },
      orderBy: { createdAt: "asc" },
      take: BATCH,
    });
    const due = candidates.filter((charge) => {
      if (charge.status === "pending" || charge.events.length > 0) return true;
      const minutes = openMinutes.get(charge.provider) ?? 0;
      return charge.createdAt.getTime() + minutes * 60_000 > now.getTime();
    });
    if (due.length > 0) {
      await tx.gatewayCharge.updateMany({
        where: { id: { in: due.map((charge) => charge.id) } },
        data: { lastCheckedAt: now },
      });
    }
    return due.map((charge) => charge.id);
  });
  if (claimed === null) return { ran: false };

  const outcomes: Partial<Record<SettleOutcome, number>> = {};
  for (const id of claimed) {
    const { outcome } = await refreshCharge(ctx, id);
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }
  return { ran: true, checked: claimed.length, outcomes };
}
