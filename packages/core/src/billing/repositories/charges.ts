import type {
  ChargeFailure,
  GatewayMethod,
  PaymentProvider as ProviderName,
} from "@waldo/contracts";
import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";

export const CHARGE_SELECT = {
  id: true,
  provider: true,
  method: true,
  billPartId: true,
  folioId: true,
  amount: true,
  tip: true,
  phoneMasked: true,
  txRef: true,
  providerRef: true,
  status: true,
  failureReason: true,
  paymentCode: true,
  otpLength: true,
  formUrl: true,
  requestedById: true,
  createdAt: true,
  expiresAt: true,
  settledAt: true,
  lastCheckedAt: true,
} as const satisfies Prisma.GatewayChargeSelect;
export type ChargeRow = Prisma.GatewayChargeGetPayload<{ select: typeof CHARGE_SELECT }>;

/** Stores a new `pending` charge. */
export function insertCharge(
  tx: Tx,
  charge: {
    id: string;
    provider: ProviderName;
    method: GatewayMethod;
    billPartId: string;
    amount: number;
    tip: number;
    phoneMasked: string | null;
    txRef: string;
    requestedById: string;
    createdAt: Date;
    expiresAt: Date;
  },
): Promise<ChargeRow> {
  return tx.gatewayCharge.create({
    data: {
      id: charge.id,
      provider: charge.provider,
      method: charge.method,
      billPartId: charge.billPartId,
      amount: charge.amount,
      tip: charge.tip,
      phoneMasked: charge.phoneMasked,
      txRef: charge.txRef,
      status: "pending",
      requestedById: charge.requestedById,
      createdAt: charge.createdAt,
      expiresAt: charge.expiresAt,
    },
    select: CHARGE_SELECT,
  });
}

/**
 * Stores a new `pending` charge on a folio (EPIC-06/D17): the amount asked,
 * no tip. `gateway_charge_one_pending_folio` allows one at a time.
 */
export function insertFolioCharge(
  tx: Tx,
  charge: {
    id: string;
    provider: ProviderName;
    method: GatewayMethod;
    folioId: string;
    amount: number;
    phoneMasked: string | null;
    txRef: string;
    requestedById: string;
    createdAt: Date;
    expiresAt: Date;
  },
): Promise<ChargeRow> {
  return tx.gatewayCharge.create({
    data: {
      id: charge.id,
      provider: charge.provider,
      method: charge.method,
      folioId: charge.folioId,
      amount: charge.amount,
      tip: 0,
      phoneMasked: charge.phoneMasked,
      txRef: charge.txRef,
      status: "pending",
      requestedById: charge.requestedById,
      createdAt: charge.createdAt,
      expiresAt: charge.expiresAt,
    },
    select: CHARGE_SELECT,
  });
}

/** Whether a charge waits on the folio (D17). */
export async function hasPendingFolioCharge(db: Db | Tx, folioId: string): Promise<boolean> {
  return (await db.gatewayCharge.count({ where: { folioId, status: "pending" } })) > 0;
}

/**
 * Cancels the folio's other pending charges asking more than `balance`,
 * which a success just left too small for them; the charges it cancelled.
 */
export function cancelOtherPendingOnFolio(
  tx: Tx,
  folioId: string,
  chargeId: string,
  balance: number,
  now: Date,
): Promise<ChargeRow[]> {
  return tx.gatewayCharge.updateManyAndReturn({
    where: { folioId, status: "pending", id: { not: chargeId }, amount: { gt: balance } },
    data: { status: "cancelled", lastCheckedAt: now },
    select: CHARGE_SELECT,
  });
}

/** Whether `error` is the database refusing a second pending charge on a part. */
export function isSecondPendingCharge(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "P2002";
}

/** Keeps what the provider answered at the start: its reference and what the guest must do. */
export async function recordProviderAnswer(
  tx: Tx,
  id: string,
  answer: {
    providerRef: string | null;
    paymentCode?: string;
    otpLength?: number;
    formUrl?: string;
  },
): Promise<void> {
  await tx.gatewayCharge.update({ where: { id }, data: answer });
}

/** Ends a charge still pending; nothing when it no longer is. */
export async function failPendingCharge(
  tx: Tx,
  id: string,
  ended: {
    status: "declined" | "failed";
    failureReason: ChargeFailure;
    lastCheckedAt: Date;
  },
): Promise<void> {
  await conditionalUpdate(tx.gatewayCharge, {
    where: { id, status: "pending" },
    data: {
      status: ended.status,
      failureReason: ended.failureReason,
      lastCheckedAt: ended.lastCheckedAt,
    },
  });
}

/** Ends a charge still pending with a failure; `RECORD_CHANGED` when it no longer is. */
export function endPendingCharge(
  tx: Tx,
  id: string,
  ended: {
    status: "declined" | "failed" | "expired";
    failureReason: ChargeFailure;
    lastCheckedAt: Date;
  },
) {
  return conditionalUpdate(tx.gatewayCharge, {
    where: { id, status: "pending" },
    data: {
      status: ended.status,
      failureReason: ended.failureReason,
      lastCheckedAt: ended.lastCheckedAt,
    },
    select: CHARGE_SELECT,
  });
}

export function findCharge(db: Db | Tx, id: string): Promise<ChargeRow | null> {
  return db.gatewayCharge.findUnique({ where: { id }, select: CHARGE_SELECT });
}

export function readCharge(db: Db | Tx, id: string): Promise<ChargeRow> {
  return db.gatewayCharge.findUniqueOrThrow({ where: { id }, select: CHARGE_SELECT });
}

/** The charge with its bill's id and owner, or `null`; a folio charge has `folioId` and no bill. */
export async function findChargeWithBill(db: Db | Tx, id: string) {
  return db.gatewayCharge.findUnique({
    where: { id },
    select: {
      ...CHARGE_SELECT,
      billPart: { select: { bill: { select: { id: true, ownerId: true } } } },
    },
  });
}

/**
 * Claims the check of a pending charge last checked at or before
 * `checkedBefore`, setting `lastCheckedAt`; `RECORD_CHANGED` when another
 * check has it or it is no longer pending.
 */
export function claimCheck(db: Db | Tx, id: string, now: Date, checkedBefore: Date) {
  return conditionalUpdate(db.gatewayCharge, {
    where: {
      id,
      status: "pending",
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: checkedBefore } }],
    },
    data: { lastCheckedAt: now },
  });
}

/** Sets `lastCheckedAt`; the charge as it is now. */
export function markChecked(tx: Tx, id: string, lastCheckedAt: Date): Promise<ChargeRow> {
  return tx.gatewayCharge.update({
    where: { id },
    data: { lastCheckedAt },
    select: CHARGE_SELECT,
  });
}

/** Cancels a pending charge; `RECORD_CHANGED` when it no longer is. */
export function cancelPendingCharge(tx: Tx, id: string, cancelledById: string, now: Date) {
  return conditionalUpdate(tx.gatewayCharge, {
    where: { id, status: "pending" },
    data: { status: "cancelled", cancelledById, lastCheckedAt: now },
    select: CHARGE_SELECT,
  });
}

/** Locks the charge's row for the rest of the transaction. */
export async function lockCharge(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "GatewayCharge" WHERE id = ${id}::uuid FOR UPDATE`;
}

/** Cancels the part's other pending charges; the charges it cancelled. */
export function cancelOtherPending(
  tx: Tx,
  billPartId: string,
  chargeId: string,
  now: Date,
): Promise<ChargeRow[]> {
  return tx.gatewayCharge.updateManyAndReturn({
    where: { billPartId, status: "pending", id: { not: chargeId } },
    data: { status: "cancelled", lastCheckedAt: now },
    select: CHARGE_SELECT,
  });
}

/** Records the charge as `succeeded`; the charge as it is now. */
export function markSucceeded(
  tx: Tx,
  id: string,
  settled: { providerRef: string | null; settledAt: Date; lastCheckedAt: Date },
): Promise<ChargeRow> {
  return tx.gatewayCharge.update({
    where: { id },
    data: {
      status: "succeeded",
      providerRef: settled.providerRef,
      failureReason: null,
      settledAt: settled.settledAt,
      lastCheckedAt: settled.lastCheckedAt,
    },
    select: CHARGE_SELECT,
  });
}

/** The charge a provider's reference names, or `null`. */
export function findChargeByTxRef(
  db: Db | Tx,
  txRef: string,
): Promise<{ id: string; provider: ProviderName } | null> {
  return db.gatewayCharge.findUnique({
    where: { txRef },
    select: { id: true, provider: true },
  });
}

/** The `charges-sweep` job's advisory lock for this transaction; `false` when another run has it. */
export async function tryLockSweep(tx: Tx): Promise<boolean> {
  const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:charges-sweep')) AS locked`;
  return lock?.locked ?? false;
}

/**
 * The charges the sweep may check (EPIC-04/D8, D9), oldest first, at most
 * `take`: pending with no news since `quiet` or past `expiresAt`; cancelled,
 * expired or failed for an unreachable provider, not checked since `quiet`,
 * unpaid and created since `createdSince`; and any not succeeded with a
 * stored event not yet processed.
 */
export async function sweepCandidates(
  tx: Tx,
  { now, quiet, createdSince, take }: { now: Date; quiet: Date; createdSince: Date; take: number },
) {
  const notChecked = {
    OR: [{ lastCheckedAt: null, createdAt: { lte: quiet } }, { lastCheckedAt: { lte: quiet } }],
  };
  return tx.gatewayCharge.findMany({
    where: {
      // A bill part's charges and a folio's (EPIC-06/D17) alike.
      OR: [
        { status: "pending", ...notChecked },
        { status: "pending", expiresAt: { lte: now } },
        {
          AND: [
            notChecked,
            { createdAt: { gte: createdSince } },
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
    take,
  });
}

/** Sets `lastCheckedAt` on the charges a sweep claimed. */
export async function claimCharges(tx: Tx, ids: string[], now: Date): Promise<void> {
  await tx.gatewayCharge.updateMany({
    where: { id: { in: ids } },
    data: { lastCheckedAt: now },
  });
}
