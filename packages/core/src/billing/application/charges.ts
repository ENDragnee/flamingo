import type { AuthorizeCharge, ChargeFailure, ChargeView, StartCharge } from "@waldo/contracts";
import { conditionalUpdate, withTx } from "@waldo/db";
import {
  isPaymentProviderError,
  PaymentRejectedError,
  type ChargeAction,
  type PaymentProvider,
} from "@waldo/payments";
import { err, isUuid, newId, ok, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { openDayOf } from "../../settings";
import { billState, readBillPayment } from "./payment-view";
import { refreshCharge, settleCharge } from "./settle";
import {
  assertTaker,
  billChanged,
  CHARGE_PENDING,
  lockBill,
  locked,
  mayTake,
  NOT_OWNER,
  PART_NOT_FOUND,
  PART_PAID,
} from "./shared";
import {
  CARD_PROVIDER_UNAVAILABLE,
  CHARGE_NOT_FOUND,
  CHARGE_SELECT,
  chargeChanged,
  chargeView,
  internationalPhone,
  maskPhone,
  newTxRef,
  POLL_EVERY_MS,
  PROVIDER_UNAVAILABLE,
  providerOf,
  refOf,
  resolveProvider,
  type ChargeCtx,
  type ChargeRow,
} from "./gateway";

const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "The day has not been opened yet. Ask the cashier.",
  details: { reason: "day_not_open" },
};
const NOTHING_TO_CHARGE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "method", messages: ["This part has nothing to pay"] }],
};
const PHONE_NEEDED: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "phone", messages: ["Enter the guest's phone number"] }],
};
const NOT_WAITING: DomainError = {
  code: "record_changed",
  message: "This charge is no longer waiting for the guest",
};
const NO_CODE: DomainError = {
  code: "conflict",
  message: "This charge does not take a code",
  details: { reason: "no_otp" },
};
const WRONG_CODE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "code", messages: ["That code is not right. Ask the guest to check it"] }],
};

/**
 * Starts a charge for one due part (EPIC-04/D8, spec "Start a Telebirr
 * charge"): a push to the guest's phone, or, for a card, the provider's card
 * form, which opens on the staff phone and takes no phone number (DEC-0043).
 * Under the bill's row lock it checks the row rule
 * (D1), the payment lock (D2), that the part is due with no charge
 * waiting ("Double tap": `charge_pending`) and that the method has a
 * provider switched on (D12; otherwise `unavailable`, `provider_unavailable`,
 * where the screen offers the manual fallback, or for a card the typed POS
 * reference). It stores the charge as
 * `pending` for the part's amount plus the tip, commits, and only then asks
 * the provider, with the full phone number, which is not kept. If the
 * provider is unreachable or refuses, the charge is `failed` with the
 * reason, and the answer says so. A card's form is kept with the charge; a
 * card answered with anything but a form, or mobile money answered with a
 * form, is `failed` (`other`).
 */
export async function startCharge(
  ctx: ChargeCtx,
  partId: string,
  input: StartCharge,
): Promise<Result<ChargeView, DomainError>> {
  const taker = assertTaker(ctx);
  if (!isUuid(partId)) return err(PART_NOT_FOUND);
  const tip = input.tip ?? 0;
  const isCard = input.method === "card";
  // The contract asks for a phone for mobile money; this keeps the rule here too.
  if (!isCard && input.phone === undefined) return err(PHONE_NEEDED);
  const phone = isCard ? null : (input.phone ?? null);

  let started: Result<{ row: ChargeRow; provider: PaymentProvider; wallet: string }, DomainError>;
  try {
    started = await withTx(ctx.db, async (tx) => {
      const found = await tx.billPart.findUnique({
        where: { id: partId },
        select: { billId: true },
      });
      if (!found) return err(PART_NOT_FOUND);
      const owner = await lockBill(tx, found.billId);
      if (!owner) return err(PART_NOT_FOUND);
      if (!mayTake(ctx, taker, owner)) return err(NOT_OWNER);

      const bill = await readBillPayment(tx, found.billId);
      const { lock } = billState(bill);
      if (lock !== null) return err(locked(lock));
      const part = bill.parts.find((candidate) => candidate.id === partId);
      if (!part || part.status !== "due") return err(PART_PAID);
      if (part.charges.length > 0) return err(CHARGE_PENDING);
      if (part.amountDue === 0) return err(NOTHING_TO_CHARGE);
      if (!(await openDayOf(tx))) return err(DAY_NOT_OPEN);

      const name = await resolveProvider(tx, ctx.payments, input.method);
      const provider = name === null ? null : providerOf(ctx.payments, name);
      const wallet = name === null ? null : ctx.payments.walletCode(name, input.method);
      if (name === null || !provider || wallet === null) {
        return err(isCard ? CARD_PROVIDER_UNAVAILABLE : PROVIDER_UNAVAILABLE);
      }

      const now = ctx.clock.now();
      const row = await tx.gatewayCharge.create({
        data: {
          id: newId(),
          provider: name,
          method: input.method,
          billPartId: partId,
          amount: part.amountDue + tip,
          tip,
          phoneMasked: phone === null ? null : maskPhone(phone),
          txRef: newTxRef(),
          status: "pending",
          requestedById: ctx.actor.id,
          createdAt: now,
          expiresAt: new Date(now.getTime() + provider.chargeTimeoutSeconds * 1_000),
        },
        select: CHARGE_SELECT,
      });
      chargeChanged(ctx, row);
      billChanged(ctx, found.billId);
      return ok({ row, provider, wallet });
    });
  } catch (error) {
    // `gateway_charge_one_pending_part`: the bill's lock makes this a backstop.
    if ((error as { code?: unknown } | null)?.code === "P2002") return err(CHARGE_PENDING);
    throw error;
  }
  if (!started.ok) return started;
  const { row, provider, wallet } = started.value;

  let action: ChargeAction | null = null;
  let failure: { status: "declined" | "failed"; reason: ChargeFailure } | null = null;
  try {
    action = await provider.createCharge({
      reference: row.txRef,
      amountMinor: row.amount,
      currency: "ETB",
      method: wallet,
      phone: phone === null ? null : internationalPhone(phone),
      expiresAt: row.expiresAt,
      callbackUrl: ctx.payments.callbackUrl(row.provider),
      metadata: { chargeId: row.id, billPartId: partId },
    });
    // A card is paid on its form, and only a card is (DEC-0043).
    if ((action.kind === "redirect") !== isCard) failure = { status: "failed", reason: "other" };
  } catch (error) {
    if (error instanceof PaymentRejectedError && error.reason === "declined") {
      failure = { status: "declined", reason: "declined_by_guest" };
    } else if (isPaymentProviderError(error) && error.code === "provider_unavailable") {
      failure = { status: "failed", reason: "provider_unavailable" };
    } else if (isPaymentProviderError(error)) {
      failure = { status: "failed", reason: "other" };
    } else {
      await endCharge(ctx, row, { status: "failed", reason: "other" }, null);
      throw error;
    }
  }
  return ok(chargeView(await endCharge(ctx, row, failure, action)));
}

/**
 * Records what the provider answered at the start: its reference and what
 * the guest must do, or the failure. The reference is kept even when the
 * charge was cancelled meanwhile, so it can still be verified.
 */
async function endCharge(
  ctx: ChargeCtx,
  row: ChargeRow,
  failure: { status: "declined" | "failed"; reason: ChargeFailure } | null,
  action: ChargeAction | null,
): Promise<ChargeRow> {
  return withTx(ctx.db, async (tx) => {
    if (action) {
      await tx.gatewayCharge.update({
        where: { id: row.id },
        data: {
          providerRef: action.providerReference,
          ...(action.kind === "payment_code" && { paymentCode: action.code }),
          ...(action.kind === "otp" && { otpLength: action.otpLength }),
          ...(action.kind === "redirect" && row.method === "card" && { formUrl: action.url }),
        },
      });
    }
    if (failure) {
      await conditionalUpdate(tx.gatewayCharge, {
        where: { id: row.id, status: "pending" },
        data: {
          status: failure.status,
          failureReason: failure.reason,
          lastCheckedAt: ctx.clock.now(),
        },
      });
    }
    const updated = await tx.gatewayCharge.findUniqueOrThrow({
      where: { id: row.id },
      select: CHARGE_SELECT,
    });
    chargeChanged(ctx, updated);
    if (failure && row.billPartId) {
      const part = await tx.billPart.findUnique({
        where: { id: row.billPartId },
        select: { billId: true },
      });
      if (part) billChanged(ctx, part.billId);
    }
    return updated;
  });
}

/** The charge if the actor may take payment on its bill, or started it (D1). */
async function chargeForTaker(
  ctx: ChargeCtx,
  chargeId: string,
): Promise<Result<ChargeRow & { billId: string }, DomainError>> {
  const taker = assertTaker(ctx);
  if (!isUuid(chargeId)) return err(CHARGE_NOT_FOUND);
  const row = await ctx.db.gatewayCharge.findUnique({
    where: { id: chargeId },
    select: {
      ...CHARGE_SELECT,
      billPart: { select: { bill: { select: { id: true, ownerId: true } } } },
    },
  });
  const bill = row?.billPart?.bill;
  if (!row || !bill) return err(CHARGE_NOT_FOUND);
  if (!mayTake(ctx, taker, bill) && row.requestedById !== ctx.actor.id) return err(NOT_OWNER);
  const { billPart: _part, ...charge } = row;
  return ok({ ...charge, billId: bill.id });
}

async function readCharge(ctx: ChargeCtx, id: string): Promise<ChargeView> {
  return chargeView(
    await ctx.db.gatewayCharge.findUniqueOrThrow({ where: { id }, select: CHARGE_SELECT }),
  );
}

/**
 * `GET /charges/{id}`, polled every 3 s while the sheet is open (D8). A
 * pending charge last checked over 3 s ago is checked now: a conditional
 * update on `lastCheckedAt` claims the check, so two phones polling ask the
 * provider once, and its verified answer goes to `settleCharge`. What a
 * device says about the charge is never asked (spec "Guest shows a success
 * screen").
 */
export async function getCharge(
  ctx: ChargeCtx,
  chargeId: string,
): Promise<Result<ChargeView, DomainError>> {
  const found = await chargeForTaker(ctx, chargeId);
  if (!found.ok) return found;
  if (found.value.status === "pending") {
    const now = ctx.clock.now();
    const claimed = await conditionalUpdate(ctx.db.gatewayCharge, {
      where: {
        id: chargeId,
        status: "pending",
        OR: [
          { lastCheckedAt: null },
          { lastCheckedAt: { lte: new Date(now.getTime() - POLL_EVERY_MS) } },
        ],
      },
      data: { lastCheckedAt: now },
    });
    if (claimed.ok) await refreshCharge(ctx, chargeId);
  }
  return ok(await readCharge(ctx, chargeId));
}

/**
 * `POST /charges/{id}/otp` (D8): the one-time code the guest received, for
 * a provider that answered with one. Its answer is the provider's word only:
 * the charge is then verified and settled as any other.
 */
export async function authorizeCharge(
  ctx: ChargeCtx,
  chargeId: string,
  input: AuthorizeCharge,
): Promise<Result<ChargeView, DomainError>> {
  const found = await chargeForTaker(ctx, chargeId);
  if (!found.ok) return found;
  const charge = found.value;
  if (charge.status !== "pending") return err(NOT_WAITING);
  const provider = providerOf(ctx.payments, charge.provider);
  const wallet = ctx.payments.walletCode(charge.provider, gatewayMethodOf(charge.method));
  if (!provider || !provider.otp.supported || charge.otpLength === null || wallet === null) {
    return err(NO_CODE);
  }
  try {
    await provider.otp.port.authorize({ ...refOf(charge), method: wallet }, input.code);
  } catch (error) {
    if (error instanceof PaymentRejectedError && error.reason === "invalid_code") {
      return err(WRONG_CODE);
    }
    if (isPaymentProviderError(error) && error.code === "provider_unavailable") {
      return err(PROVIDER_UNAVAILABLE);
    }
    throw error;
  }
  const settled = await refreshCharge(ctx, chargeId);
  if (settled.outcome === "pending" || settled.outcome === "unavailable") {
    // Nothing settled yet: still tell the sheets that a code was entered (D14).
    await withTx(ctx.db, async (tx) => {
      const row = await tx.gatewayCharge.update({
        where: { id: chargeId },
        data: { lastCheckedAt: ctx.clock.now() },
        select: CHARGE_SELECT,
      });
      chargeChanged(ctx, row);
    });
  }
  return ok(await readCharge(ctx, chargeId));
}

/**
 * `POST /charges/{id}/cancel` (D8): a conditional update `pending →
 * cancelled`, after which the part takes another method at once. After the
 * commit the charge is closed at the provider when the adapter can (best
 * effort). If the provider says the guest already paid, that success
 * settles as D9 says: it pays the part while the part is still due.
 */
export async function cancelCharge(
  ctx: ChargeCtx,
  chargeId: string,
): Promise<Result<ChargeView, DomainError>> {
  const found = await chargeForTaker(ctx, chargeId);
  if (!found.ok) return found;
  const { billId } = found.value;

  const cancelled = await withTx(ctx.db, async (tx): Promise<Result<ChargeRow, DomainError>> => {
    const moved = await conditionalUpdate(tx.gatewayCharge, {
      where: { id: chargeId, status: "pending" },
      data: { status: "cancelled", cancelledById: ctx.actor.id, lastCheckedAt: ctx.clock.now() },
      select: CHARGE_SELECT,
    });
    if (!moved.ok) return err(NOT_WAITING);
    chargeChanged(ctx, moved.value);
    billChanged(ctx, billId);
    return ok(moved.value);
  });
  if (!cancelled.ok) return cancelled;

  const row = cancelled.value;
  const provider = providerOf(ctx.payments, row.provider);
  if (provider?.closeCheckout.supported && row.providerRef !== null) {
    try {
      const closed = await provider.closeCheckout.port.close(refOf(row));
      if (closed.outcome === "too_late") await settleCharge(ctx, row.id, closed.result);
    } catch {
      // Best effort: the sweep verifies a cancelled charge while the
      // provider may still take the money (D8, D9).
    }
  }
  return ok(await readCharge(ctx, chargeId));
}

/** A charge's method is always a gateway method (`gateway_charge_method`). */
function gatewayMethodOf(method: ChargeRow["method"]): "card" | "telebirr" | "cbe_birr" {
  if (method === "card" || method === "telebirr" || method === "cbe_birr") return method;
  throw new Error(`A charge cannot be paid by ${method}`);
}
