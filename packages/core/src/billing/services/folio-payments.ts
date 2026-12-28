import type {
  ChargeFailure,
  ChargeView,
  FolioPayment,
  FolioView,
  StartFolioCharge,
} from "@waldo/contracts";
import {
  isPaymentProviderError,
  PaymentRejectedError,
  type ChargeAction,
  type PaymentProvider,
} from "@waldo/payments";
import { err, etb, isUuid, newId, ok, santim, type Result } from "@waldo/shared";
import type { DomainError } from "../../context";
import { folioBalance, folioLabel, folioViewOf, lockOpenFolio, postFolioPayment } from "../../inn";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import {
  hasPendingFolioCharge,
  insertFolioCharge,
  isSecondPendingCharge,
  type ChargeRow,
} from "../repositories/charges";
import { insertFolioPayment } from "../repositories/payments";
import { endCharge } from "./charges";
import {
  CARD_PROVIDER_UNAVAILABLE,
  cardProviderSet,
  internationalPhone,
  maskPhone,
  newTxRef,
  PROVIDER_UNAVAILABLE,
  providerOf,
  resolveProvider,
  type ChargeCtx,
} from "./gateway";
import { announceCharge, MANAGE_FOLIOS, viewOfCharge } from "./settle";

/**
 * Payments on a guest's folio (EPIC-06/D17): typed ones (cash, card with
 * its POS reference, or a manual entry) and gateway charges. Payments and
 * charges are `billing`'s rows, so these use cases are here and call
 * `inn`'s tx-scoped functions; their routes are in the `inn` API module.
 * Each needs `inn.folio.manage`, so the `inn` flag decides them (D22).
 * A folio payment has no tip and is never more than the balance due: the
 * folio never owes the guest (DEC-0042).
 */

const FOLIO_NOT_FOUND: DomainError = { code: "not_found", message: "No such folio" };
const FOLIO_CLOSED: DomainError = {
  code: "conflict",
  message: "The folio is closed",
  details: { reason: "folio_closed" },
};
const DAY_NOT_OPEN: DomainError = {
  code: "conflict",
  message: "The day has not been opened yet. Ask the cashier.",
  details: { reason: "day_not_open" },
};
const CHARGE_PENDING: DomainError = {
  code: "conflict",
  message: "A charge is waiting for the guest on this folio. Cancel it first",
  details: { reason: "charge_pending" },
};
const CARD_REASON_NEEDED: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [
    {
      field: "reason",
      messages: ["Card is charged through the provider. Say why it is typed in instead"],
    },
  ],
};
const PHONE_NEEDED: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "phone", messages: ["Enter the guest's phone number"] }],
};

/** `validation` on `amount` with the balance due (spec "More than is due"). */
function moreThanDue(balance: number): DomainError {
  const message =
    balance > 0 ? `The folio has ${etb(santim(balance))} due` : "The folio has nothing due";
  return {
    code: "validation",
    message: "Some fields are not valid",
    fields: [{ field: "amount", messages: [message] }],
    details: { balance },
  };
}

/** What a folio's lock refused, as the API says it. */
const refusalOf = (reason: "not_found" | "folio_closed") =>
  reason === "not_found" ? FOLIO_NOT_FOUND : FOLIO_CLOSED;

/**
 * `POST /inn/folios/{id}/payments` (D17): a payment staff type in, as on a
 * bill (EPIC-04/D4, D10). In one transaction: the open folio's lock
 * (`folio_closed`), the open business day (`day_not_open`), the amount from
 * 1 santim to the balance due (`validation` on `amount`, with the balance),
 * no charge waiting (`charge_pending`); then the `Payment` (`folioId`, no
 * tip, the taker, the open day) and `inn`'s `payment` line. A manual
 * payment, or a card typed in with a reason, is audited as `payment.manual`
 * and listed for review with the folio's label; a card typed in with no
 * reason while a provider is set for Card is refused, as on a bill
 * (DEC-0043). Answers the folio.
 */
export async function recordFolioPayment(
  ctx: ChargeCtx,
  folioId: string,
  input: FolioPayment,
): Promise<Result<FolioView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_FOLIOS);
  if (!isUuid(folioId)) return err(FOLIO_NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<FolioView, DomainError>> => {
    const locked = await lockOpenFolio(tx, folioId);
    if (!locked.ok) return err(refusalOf(locked.error));
    const folio = locked.value;
    const day = await openDayOf(tx);
    if (!day) return err(DAY_NOT_OPEN);
    const balance = folioBalance(folio.lines);
    if (input.amount > balance) return err(moreThanDue(balance));
    if (await hasPendingFolioCharge(tx, folioId)) return err(CHARGE_PENDING);

    const reason = input.entry === "counter" ? null : (input.reason ?? null);
    if (input.entry === "pos" && reason === null && (await cardProviderSet(tx, ctx.payments))) {
      return err(CARD_REASON_NEEDED);
    }
    const reference = input.entry === "counter" ? null : input.reference;
    const now = ctx.clock.now();
    const paymentId = newId();
    await insertFolioPayment(tx, {
      id: paymentId,
      folioId,
      method: input.method,
      entry: input.entry,
      amount: input.amount,
      reference,
      manualReason: reason,
      chargeId: null,
      isOverpayment: false,
      takenById: ctx.actor.id,
      businessDayId: day.id,
      at: now,
    });
    await postFolioPayment(ctx, tx, {
      folioId,
      paymentId,
      amount: input.amount,
      method: input.method,
      postedById: ctx.actor.id,
      businessDayId: day.id,
      at: now,
    });

    if (input.entry !== "counter" && reason !== null) {
      await ctx.audit.inTransaction(tx, {
        action: "payment.manual",
        target: { type: "payment", id: paymentId, label: `${folioLabel(folio)} folio` },
        actor: { id: ctx.actor.id, label: ctx.actor.name },
        before: null,
        after: {
          folioId,
          method: input.method,
          amount: input.amount,
          entry: input.entry,
          reference: input.reference,
          reason,
        },
        request: ctx.request,
      });
    }
    const view = await folioViewOf(tx, folioId);
    if (!view) return err(FOLIO_NOT_FOUND);
    return ok(view);
  });
}

/**
 * `POST /inn/folios/{id}/charges` (D17): a gateway charge for at most the
 * balance, as EPIC-04/D8 starts one for a part: Telebirr or CBE Birr pushed
 * to the guest's phone, or for a card the provider's form (DEC-0043). Under
 * the open folio's lock it checks the balance, that no charge waits
 * (`charge_pending`, backed by `gateway_charge_one_pending_folio`), the open
 * day and that the method has a provider (`unavailable`,
 * `provider_unavailable`); stores the charge as `pending` with `folioId`
 * and no tip, commits, and only then asks the provider. Polling, the code,
 * cancel, the webhook and the sweep reach it as any charge, and
 * `settleCharge` pays the folio.
 */
export async function startFolioCharge(
  ctx: ChargeCtx,
  folioId: string,
  input: StartFolioCharge,
): Promise<Result<ChargeView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_FOLIOS);
  if (!isUuid(folioId)) return err(FOLIO_NOT_FOUND);
  const isCard = input.method === "card";
  if (!isCard && input.phone === undefined) return err(PHONE_NEEDED);
  const phone = isCard ? null : (input.phone ?? null);

  let started: Result<{ row: ChargeRow; provider: PaymentProvider; wallet: string }, DomainError>;
  try {
    started = await withTx(ctx.db, async (tx) => {
      const locked = await lockOpenFolio(tx, folioId);
      if (!locked.ok) return err(refusalOf(locked.error));
      const balance = folioBalance(locked.value.lines);
      if (input.amount > balance) return err(moreThanDue(balance));
      if (await hasPendingFolioCharge(tx, folioId)) return err(CHARGE_PENDING);
      if (!(await openDayOf(tx))) return err(DAY_NOT_OPEN);

      const name = await resolveProvider(tx, ctx.payments, input.method);
      const provider = name === null ? null : providerOf(ctx.payments, name);
      const wallet = name === null ? null : ctx.payments.walletCode(name, input.method);
      if (name === null || !provider || wallet === null) {
        return err(isCard ? CARD_PROVIDER_UNAVAILABLE : PROVIDER_UNAVAILABLE);
      }

      const now = ctx.clock.now();
      const row = await insertFolioCharge(tx, {
        id: newId(),
        provider: name,
        method: input.method,
        folioId,
        amount: input.amount,
        phoneMasked: phone === null ? null : maskPhone(phone),
        txRef: newTxRef(),
        requestedById: ctx.actor.id,
        createdAt: now,
        expiresAt: new Date(now.getTime() + provider.chargeTimeoutSeconds * 1_000),
      });
      announceCharge(ctx, row);
      return ok({ row, provider, wallet });
    });
  } catch (error) {
    // `gateway_charge_one_pending_folio`: the folio's lock makes this a backstop.
    if (isSecondPendingCharge(error)) return err(CHARGE_PENDING);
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
      metadata: { chargeId: row.id, folioId },
    });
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
  return ok(viewOfCharge(await endCharge(ctx, row, failure, action)));
}
