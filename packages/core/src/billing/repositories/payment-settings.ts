import type { GatewayMethod, PaymentProvider as ProviderName } from "@waldo/contracts";
import { conditionalUpdate, type Db, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/** `VenueSettings.discountLimit` when the settings row does not exist yet (its column default). */
export const DEFAULT_DISCOUNT_LIMIT = 20_000;

/** The venue's discount limit (EPIC-04/D5). */
export async function discountLimitOf(tx: Tx): Promise<number> {
  const settings = await tx.venueSettings.findUnique({
    where: { id: 1 },
    select: { discountLimit: true },
  });
  return settings?.discountLimit ?? DEFAULT_DISCOUNT_LIMIT;
}

/** The discount limit and the settings row's version, or `null` while no row is stored. */
export function readVenuePayments(
  db: Db | Tx,
): Promise<{ discountLimit: number; version: number } | null> {
  return db.venueSettings.findUnique({
    where: { id: 1 },
    select: { discountLimit: true, version: true },
  });
}

/** Makes sure the settings row exists. */
export async function ensureVenueSettings(tx: Tx): Promise<void> {
  await tx.venueSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

/** Sets the discount limit if the row still has `version`; `RECORD_CHANGED` otherwise. */
export function updateDiscountLimit(
  tx: Tx,
  version: number,
  discountLimit: number,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.venueSettings, {
    where: { id: 1, version },
    data: { discountLimit, version: { increment: 1 } },
  });
}

/** The provider stored for each method that has one. */
export async function methodProviders(db: Db | Tx) {
  return db.paymentMethodProvider.findMany({ select: { method: true, provider: true } });
}

/** The provider stored for one method, or `null`. */
export function methodProviderOf(
  tx: Tx,
  method: GatewayMethod,
): Promise<{ provider: ProviderName } | null> {
  return tx.paymentMethodProvider.findUnique({ where: { method }, select: { provider: true } });
}

export async function clearMethodProvider(tx: Tx, method: GatewayMethod): Promise<void> {
  await tx.paymentMethodProvider.deleteMany({ where: { method } });
}

export async function setMethodProvider(
  tx: Tx,
  method: GatewayMethod,
  provider: ProviderName,
  updatedById: string,
): Promise<void> {
  await tx.paymentMethodProvider.upsert({
    where: { method },
    create: { method, provider, updatedById },
    update: { provider, updatedById, version: { increment: 1 } },
  });
}
