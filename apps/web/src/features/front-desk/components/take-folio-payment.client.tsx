"use client";

import type { Folio, FolioPayment } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { cn } from "@waldo/ui/lib/utils";
import { useLayoutEffect, useState, type RefObject } from "react";
import { failureText } from "@/shared/charges";
import { Outcome } from "@/shared/panel-form.client";
import { isCharged, METHOD_LABEL } from "@/shared/payment-methods";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useFolioCharges, useTakeFolioPayment } from "../hooks/use-folio";
import {
  amountText,
  chargeTargetOf,
  NO_FOLIO_PAYMENT,
  type FolioPaymentDraft,
  type SentFolioPayment,
} from "../view-models/folio";
import { FolioPaymentForm } from "./folio-payment-form.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface TakeFolioPaymentProps {
  folio: Folio;
  staffId: string;
  /** Where focus goes when the button may be gone. */
  due: RefObject<HTMLElement | null>;
}

/**
 * "Take a payment" on the folio (FEATURE-0611, task 11.1; EPIC-06/D17): taken
 * by staff, or charged through the provider. Once it is paid the sheet closes
 * and the page says so, so a second tap can't take the rest of the balance.
 */
export function TakeFolioPayment({ folio, staffId, due }: TakeFolioPaymentProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState(NOTHING_YET);
  // They stay while the sheet is closed: a request with no answer goes again as it was.
  const [draft, setDraft] = useState<FolioPaymentDraft>(NO_FOLIO_PAYMENT);
  const [taken, setTaken] = useState<FolioPayment | null>(null);
  // Only the API knows that a provider is set for Card; then a typed one needs a reason.
  const [cardReason, setCardReason] = useState(false);

  const taking = useTakeFolioPayment(folio.id, {
    staffId,
    onOutcome: (became) => {
      setOutcome(became);
      setOpen(false);
      // What an earlier charge failed for is old by now.
      if (became.done) charging.forget(folio.id);
    },
  });
  const charging = useFolioCharges(folio, {
    onOutcome: setOutcome,
    onOver: (over, charge) => {
      // What was refused because the charge waited is no longer true.
      reset();
      charging.clear();
      if (charge.status === "succeeded") setOpen(false);
      const failed = over.done === null && !open;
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
    // With no answer, only the same request may go again.
    if (!taking.unanswered) taking.clear();
    if (!charging.startUnanswered) charging.clear();
  };
  if (taking.refusal?.fields["reason"] && draft.entry === "pos" && !cardReason) {
    setCardReason(true);
  }

  const pending = taking.pending || charging.pending;
  const unanswered = taking.unanswered || charging.startUnanswered;
  const payable = folio.status === "open" && (folio.balance > 0 || folio.pendingCharge !== null);

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setOutcome(NOTHING_YET);
    },
    [],
  );

  const start = () => {
    if (!unanswered) {
      reset();
      const { shown } = charging.of(chargeTargetOf(folio));
      // Another try after a charge is for the same amount, by the same method.
      const last = folio.pendingCharge ?? (shown?.state === "ended" ? shown.charge : null);
      setDraft({
        ...NO_FOLIO_PAYMENT,
        ...(last &&
          isCharged(last.method) && {
            entry: last.method,
            method: last.method,
            amount: amountText(last.amount),
          }),
      });
    }
    setOpen(true);
  };
  const send = ({ kind, body }: SentFolioPayment) => {
    if (pending) return;
    reset();
    // The balance may change while it is sent, and this must not.
    setDraft((before) => ({ ...before, amount: before.amount ?? amountText(body.amount) }));
    if (kind === "charge") {
      charging.start({ targetId: folio.id, body });
      return;
    }
    setTaken(body);
    taking.send(body);
  };
  const sendAgain = () => {
    if (pending) return;
    if (charging.startUnanswered) charging.startAgain();
    else if (taken) taking.send(taken);
  };

  return (
    <>
      {(payable || unanswered) && (
        <Button type="button" className="self-start" onClick={start}>
          {folio.pendingCharge ? "See the charge" : "Take a payment"}
        </Button>
      )}
      <output className="font-semibold break-words text-ready empty:hidden">
        {!open && outcome.done}
      </output>
      <p role="alert" className="font-medium text-destructive empty:hidden">
        {!open && outcome.refusal}
      </p>
      <Sheet
        open={open}
        title="Take a payment"
        description={`${folio.booking.guest.fullName}${folio.booking.room ? `, room ${folio.booking.room.number}` : ""}`}
        {...((outcome.done || outcome.refusal || !payable) && { finalFocus: due })}
        onClose={() => {
          // Whether it went through is about to be known.
          if (pending) return;
          reset();
          setOpen(false);
        }}
      >
        {/* With nothing to say it takes no room, and stays for what it says next. */}
        <div className={cn(!outcome.done && !outcome.refusal && "-mb-4")}>
          <Outcome done={outcome.done} refusal={outcome.refusal} />
        </div>
        <FolioPaymentForm
          folio={folio}
          draft={draft}
          cardReason={cardReason}
          charging={charging}
          refusal={taking.refusal}
          pending={pending}
          unanswered={unanswered}
          onEdit={(change) => {
            setDraft((before) => ({ ...before, ...change }));
            reset();
          }}
          onSend={send}
          onSendAgain={sendAgain}
        />
      </Sheet>
    </>
  );
}
