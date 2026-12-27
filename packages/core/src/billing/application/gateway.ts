import type {
  ChargeAction,
  ChargeFailure,
  ChargeView,
  GatewayMethod,
  PaymentProvider as ProviderName,
} from "@waldo/contracts";
import type { Prisma, Tx } from "@waldo/db";
import type {
  PaymentFailureReason,
  PaymentProvider,
  PaymentRegistry,
  PaymentResult,
} from "@waldo/payments";
import type { Ctx, DomainError } from "../../context";

/**
 * The payment providers the app built (EPIC-04/D12, DEC-0024): the port
 * keyed by provider, and what the app decides about each. `core` never sees
 * an adapter, only `@waldo/payments`' port.
 */
export interface Payments {
  /** Every provider the app built; `isEnabled` says which take new charges. */
  registry: PaymentRegistry;
  /**
   * The provider's own code for a method (`telebirr` → Chapa's `telebirr`,
   * YagoutPay's `TELEBIRR`), or `null` when it does not take that method.
   */
  walletCode(provider: ProviderName, method: GatewayMethod): string | null;
  /** Where the provider sends its webhook for a charge, when it takes one per charge. */
  callbackUrl(provider: ProviderName): string | null;
}

/** A staff use case that reaches a provider. */
export type ChargeCtx = Ctx & { payments: Payments };

/**
 * What settlement needs when nobody signed in started it: the webhook and
 * the `charges-sweep` job (EPIC-04/D8). No actor, so nothing is audited.
 */
export type GatewayCtx = Pick<Ctx, "db" | "clock" | "events" | "cache"> & { payments: Payments };

/** How often the sheet's polling may ask the provider (D8). */
export const POLL_EVERY_MS = 3_000;

export const PROVIDER_UNAVAILABLE: DomainError = {
  code: "unavailable",
  message: "Mobile payment is not available now. Record it by hand with a reference",
  details: { reason: "provider_unavailable" },
};
/** Card with no provider (DEC-0043): staff type the POS approval reference instead. */
export const CARD_PROVIDER_UNAVAILABLE: DomainError = {
  code: "unavailable",
  message:
    "Card payment through the provider is not available now. Enter the POS approval reference",
  details: { reason: "provider_unavailable" },
};
export const CHARGE_NOT_FOUND: DomainError = { code: "not_found", message: "No such charge" };

/**
 * The provider new charges of `method` use (D12): its row's provider if that
 * one is switched on; with no row, `simulated` if it is on; otherwise none,
 * and staff use the manual fallback. A provider that does not take the
 * method counts as none.
 */
export async function resolveProvider(
  tx: Tx,
  payments: Payments,
  method: GatewayMethod,
): Promise<ProviderName | null> {
  const row = await tx.paymentMethodProvider.findUnique({
    where: { method },
    select: { provider: true },
  });
  return usable(payments, method, row ? row.provider : "simulated");
}

/**
 * Whether admin set a provider for Card that takes new charges (DEC-0043):
 * then a card typed in with the POS reference needs a reason and is listed
 * for review (D10). The `simulated` fallback with no row does not count.
 */
export async function cardProviderSet(tx: Tx, payments: Payments): Promise<boolean> {
  const row = await tx.paymentMethodProvider.findUnique({
    where: { method: "card" },
    select: { provider: true },
  });
  return row !== null && usable(payments, "card", row.provider) !== null;
}

/** The provider if it is switched on and takes the method. */
export function usable(
  payments: Payments,
  method: GatewayMethod,
  provider: ProviderName,
): ProviderName | null {
  if (!payments.registry.isEnabled(provider)) return null;
  return payments.walletCode(provider, method) === null ? null : provider;
}

/** The built provider of a stored charge, switched on or not (a charge keeps its provider). */
export function providerOf(payments: Payments, name: ProviderName): PaymentProvider | null {
  return payments.registry.get(name);
}

/** The port's failure reasons as staff are told them (spec "Guest declines"). */
export const FAILURE_OF: Record<PaymentFailureReason, ChargeFailure> = {
  declined: "declined_by_guest",
  wrong_pin: "wrong_pin",
  insufficient_balance: "insufficient_balance",
  timed_out: "timed_out",
  unavailable: "provider_unavailable",
  other: "other",
};

/** The status a charge ends in for a failure (D8): declined, expired, or failed. */
export function endedStatus(reason: PaymentFailureReason): "declined" | "expired" | "failed" {
  if (reason === "declined") return "declined";
  if (reason === "timed_out") return "expired";
  return "failed";
}

/** A short, unique reference for the provider: Chapa takes at most 20 characters. */
export function newTxRef(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  let ref = "FL";
  for (const byte of bytes) ref += ALPHABET[byte % ALPHABET.length];
  return ref;
}

/** `+251911234567` from any form `guestPhoneSchema` accepts (09…, 07…, 251…, +251…). */
export function internationalPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return `+251${digits.slice(-9)}`;
}

/** "09•••••567": the full number goes to the provider and is not kept (ARCH-009 §7). */
export function maskPhone(phone: string): string {
  const local = `0${phone.replace(/\D/g, "").slice(-9)}`;
  return `${local.slice(0, 2)}•••••${local.slice(-3)}`;
}

export const CHARGE_SELECT = {
  id: true,
  provider: true,
  method: true,
  billPartId: true,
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

function actionOf(row: ChargeRow): ChargeAction | null {
  if (row.status !== "pending") return null;
  if (row.paymentCode !== null) return { kind: "payment_code", code: row.paymentCode };
  if (row.otpLength !== null) return { kind: "otp", length: row.otpLength };
  if (row.formUrl !== null) return { kind: "redirect", url: row.formUrl };
  return { kind: "ussd_push" };
}

export function chargeView(row: ChargeRow): ChargeView {
  return {
    id: row.id,
    billPartId: row.billPartId,
    method: row.method,
    provider: row.provider,
    amount: row.amount,
    tip: row.tip,
    phoneMasked: row.phoneMasked,
    status: row.status,
    failure: (row.failureReason as ChargeFailure | null) ?? null,
    action: actionOf(row),
    providerRef: row.status === "succeeded" ? row.providerRef : null,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    settledAt: row.settledAt?.toISOString() ?? null,
  };
}

/**
 * `charge.changed` (D14): on `cashier` as a bare signal, and on the
 * requester's own topic with the charge, so their sheet needs no refetch.
 */
export function chargeChanged(ctx: Pick<Ctx, "events">, row: ChargeRow): void {
  ctx.events.add("cashier", { type: "charge.changed", id: row.id });
  ctx.events.add(`user:${row.requestedById}`, {
    type: "charge.changed",
    id: row.id,
    charge: chargeView(row),
  });
}

/** The `PaymentRef` of a stored charge. */
export function refOf(row: Pick<ChargeRow, "txRef" | "providerRef">) {
  return { reference: row.txRef, providerReference: row.providerRef };
}

/** What a verify answered, or why it could not. */
export type Verified =
  | { ok: true; result: PaymentResult }
  | { ok: false; reason: "unavailable" | "not_found" | "no_provider" };
