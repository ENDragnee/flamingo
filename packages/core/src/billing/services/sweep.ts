import { withTx } from "../../transaction";
import { claimCharges, sweepCandidates, tryLockSweep } from "../repositories/charges";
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
  // The longest a provider stays open; each charge is then held to its own.
  const providers = (["chapa", "yagoutpay", "simulated"] as const).flatMap((name) => {
    const provider = ctx.payments.registry.get(name);
    return provider ? [[name, provider.checkoutOpenMinutes] as const] : [];
  });
  const openMinutes = new Map<string, number>(providers);
  const longest = Math.max(0, ...openMinutes.values());

  const claimed = await withTx(ctx.db, async (tx) => {
    if (!(await tryLockSweep(tx))) return null;
    const candidates = await sweepCandidates(tx, {
      now,
      quiet,
      createdSince: new Date(now.getTime() - longest * 60_000),
      take: BATCH,
    });
    const due = candidates.filter((charge) => {
      if (charge.status === "pending" || charge.events.length > 0) return true;
      const minutes = openMinutes.get(charge.provider) ?? 0;
      return charge.createdAt.getTime() + minutes * 60_000 > now.getTime();
    });
    if (due.length > 0) {
      await claimCharges(
        tx,
        due.map((charge) => charge.id),
        now,
      );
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
