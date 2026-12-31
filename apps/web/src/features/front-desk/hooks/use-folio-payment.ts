"use client";

import type { Folio, FolioPayment } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { useLayoutEffect, useState } from "react";
import { failureText } from "@/shared/charges";
import { isCharged, METHOD_LABEL } from "@/shared/payment-methods";
import type { QueueOutcome } from "@/shared/queue-action.client";
import {
  amountText,
  chargeTargetOf,
  NO_FOLIO_PAYMENT,
  type FolioPaymentDraft,
  type SentFolioPayment,
} from "../view-models/folio";
import { useFolioCharges, useTakeFolioPayment } from "./use-folio";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/** The sheets a folio is paid in: "Take a payment", and "Check out". */
export type FolioSheet = "payment" | "check_out";

export type FolioPaying = ReturnType<typeof useFolioPayment>;

/**
 * Paying a booking's folio (EPIC-06/D17), once for both sheets: a payment that
 * got no answer in one, or a charge that waits, holds the other too. `folio`
 * is missing until it is read, and for whoever may not see it.
 */
export function useFolioPayment(
  folio: Folio | null | undefined,
  { folioId, staffId }: { folioId: string | null; staffId: string },
) {
  const [sheet, setSheet] = useState<FolioSheet | null>(null);
  const [outcome, setOutcome] = useState(NOTHING_YET);
  /** The outcome is a payment, so another one has to be asked for first. */
  const [paid, setPaid] = useState(false);
  // They stay while the sheet is closed: a request with no answer goes again as it was.
  const [draft, setDraft] = useState<FolioPaymentDraft>(NO_FOLIO_PAYMENT);
  const [taken, setTaken] = useState<FolioPayment | null>(null);
  // Only the API knows that a provider is set for Card; then a typed one needs a reason.
  const [cardReason, setCardReason] = useState(false);

  // Once it is paid "Take a payment" closes and the page says so, so a second
  // tap can't take the rest. "Check out" goes on.
  const closePayment = () => setSheet((now) => (now === "payment" ? null : now));

  const taking = useTakeFolioPayment(folioId ?? "", {
    staffId,
    onOutcome: (became) => {
      setOutcome(became);
      setPaid(became.done !== null);
      closePayment();
      // What an earlier charge failed for is old by now.
      if (became.done && folioId) charging.forget(folioId);
    },
  });
  const charging = useFolioCharges(folio, {
    onOutcome: setOutcome,
    onOver: (over, charge) => {
      // What was refused because the charge waited is no longer true.
      reset();
      charging.clear();
      if (charge.status === "succeeded") {
        setPaid(true);
        closePayment();
      }
      const failed = over.done === null && sheet === null;
      setOutcome(
        failed
          ? {
              done: null,
              refusal: `${failureText(charge)}. ${etb(santim(charge.amount))} by ${METHOD_LABEL[charge.method]} was not taken.`,
            }
          : over,
      );
    },
  });
  const reset = () => {
    setOutcome(NOTHING_YET);
    setPaid(false);
    // With no answer, only the same request may go again.
    if (!taking.unanswered) taking.clear();
    if (!charging.startUnanswered) charging.clear();
  };
  if (taking.refusal?.fields["reason"] && draft.entry === "pos" && !cardReason) {
    setCardReason(true);
  }

  const pending = taking.pending || charging.pending;
  const unanswered = taking.unanswered || charging.startUnanswered;

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      setSheet(null);
      setOutcome(NOTHING_YET);
      setPaid(false);
    },
    [],
  );

  /** A new payment, of the balance due unless a charge says otherwise. */
  const begin = () => {
    if (unanswered) return;
    reset();
    const shown = folio ? charging.of(chargeTargetOf(folio)).shown : null;
    // Another try after a charge is for the same amount, by the same method.
    const last = folio?.pendingCharge ?? (shown?.state === "ended" ? shown.charge : null);
    setDraft({
      ...NO_FOLIO_PAYMENT,
      ...(last &&
        isCharged(last.method) && {
          entry: last.method,
          method: last.method,
          amount: amountText(last.amount),
        }),
    });
  };

  return {
    sheet,
    open: (which: FolioSheet) => {
      begin();
      setSheet(which);
    },
    close: () => {
      // Whether it went through is about to be known.
      if (pending) return;
      reset();
      setSheet(null);
    },
    begin,
    outcome,
    paid,
    draft,
    cardReason,
    charging,
    refusal: taking.refusal,
    pending,
    unanswered,
    edit: (change: Partial<FolioPaymentDraft>) => {
      setDraft((before) => ({ ...before, ...change }));
      reset();
    },
    send: ({ kind, body }: SentFolioPayment) => {
      if (pending || !folioId) return;
      reset();
      // The balance may change while it is sent, and this must not.
      setDraft((before) => ({ ...before, amount: before.amount ?? amountText(body.amount) }));
      if (kind === "charge") {
        charging.start({ targetId: folioId, body });
        return;
      }
      setTaken(body);
      taking.send(body);
    },
    sendAgain: () => {
      if (pending) return;
      if (charging.startUnanswered) charging.startAgain();
      else if (taken) taking.send(taken);
    },
  };
}
