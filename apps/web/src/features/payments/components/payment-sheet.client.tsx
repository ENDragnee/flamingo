"use client";

import { ApiError, type BillPayment, type SplitBill } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { Sheet } from "@waldo/ui/components/sheet";
import { cn } from "@waldo/ui/lib/utils";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useBillPayment, useRecordPayment, useSplitBill } from "../hooks/use-payment";
import {
  blockedText,
  METHOD_LABEL,
  partToPay,
  paymentsOf,
  type SentPayment,
} from "../view-models/payments";
import { canSplit, fixedText, isSplit, partSetOf } from "../view-models/split";
import { BillParts } from "./bill-parts.client";
import { PaymentForm } from "./payment-form.client";
import { SplitStep } from "./split-step.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface PaymentSheetProps {
  billId: string;
  /** "Table 4" or the tab's name, for the title until the bill is read. */
  label?: string;
  open: boolean;
  onClose: () => void;
  finalFocus: RefObject<HTMLElement | null>;
}

/**
 * Takes payment on a bill (FEATURE-0402, task 2.8; EPIC-04/D15): why it is
 * locked, or what is owed, how it is split (FEATURE-0403) and how it is paid.
 * Keep it drawn while it is closed: see `useRecordPayment`.
 */
export function PaymentSheet({ billId, label, open, onClose, finalFocus }: PaymentSheetProps) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const { payment, error } = useBillPayment(billId, open);
  const paying = useRecordPayment(billId, setOutcome);
  const splitting = useSplitBill(billId, setOutcome);
  const pending = paying.pending || splitting.pending;
  const name = payment?.bill.label ?? label;
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  const reset = () => {
    setOutcome(NOTHING_YET);
    paying.clear();
    splitting.clear();
  };

  return (
    <Sheet
      open={open}
      title={name ? `Take payment, ${name}` : "Take payment"}
      description={payment && `Bill #${payment.bill.number} · ${payment.bill.owner.name}`}
      finalFocus={finalFocus}
      onClose={() => {
        // Whether it went through is about to be known.
        if (pending) return;
        reset();
        onClose();
      }}
    >
      {error ? (
        <p role="alert" className="font-medium text-destructive">
          {error instanceof ApiError && error.code === "forbidden"
            ? error.message
            : "Couldn't load what is owed. Close this and try again."}
        </p>
      ) : payment ? (
        <Contents
          payment={payment}
          outcome={outcome}
          pending={pending}
          paymentRefusal={paying.refusal}
          splitRefusal={splitting.refusal}
          onEdit={reset}
          onPay={(sent) => {
            if (pending) return;
            reset();
            paying.send(sent);
          }}
          onSplit={(body) => {
            if (pending) return;
            reset();
            splitting.send({ replaces: partSetOf(payment), body });
          }}
        />
      ) : (
        <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
      )}
    </Sheet>
  );
}

interface ContentsProps {
  payment: BillPayment;
  outcome: QueueOutcome;
  pending: boolean;
  paymentRefusal: Refusal | null;
  splitRefusal: Refusal | null;
  onEdit: () => void;
  onPay: (payment: SentPayment) => void;
  onSplit: (body: SplitBill) => void;
}

function Contents({
  payment,
  outcome,
  pending,
  paymentRefusal,
  splitRefusal,
  onEdit,
  onPay,
  onSplit,
}: ContentsProps) {
  const totals = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // The set of parts the split step was opened on: once the bill has another, the step is over.
  const [splitFrom, setSplitFrom] = useState<string | null>(null);
  const part = partToPay(payment, chosen);
  const blocked = blockedText(payment);
  const split = isSplit(payment);
  const splittable = canSplit(payment);
  const splitting = splittable && splitFrom === partSetOf(payment);
  const fixed = fixedText(payment);
  const refusal = outcome.refusal ?? (splitting ? null : (splitRefusal?.message ?? null));

  // The form that had the focus is gone, or is the next part's.
  useLayoutEffect(() => {
    if (outcome.done) totals.current?.focus();
  }, [outcome.done]);

  return (
    <>
      <div ref={totals} tabIndex={-1} className="flex flex-col gap-3 outline-none">
        <Totals payment={payment} />
      </div>
      {/* With nothing to say it takes no room, and stays for what it says next. */}
      <div className={cn(!outcome.done && !refusal && "-mb-4")}>
        <Outcome done={outcome.done} refusal={refusal} />
      </div>
      {splitting ? (
        <SplitStep
          payment={payment}
          pending={pending}
          refusal={splitRefusal}
          onEdit={onEdit}
          onBack={() => {
            onEdit();
            setSplitFrom(null);
            totals.current?.focus();
          }}
          onSplit={onSplit}
        />
      ) : (
        <>
          {split && (
            <BillParts
              payment={payment}
              chosen={blocked ? null : (part?.id ?? null)}
              onChoose={(partId) => {
                // What is being paid can't be changed.
                if (pending) return;
                setChosen(partId);
                onEdit();
              }}
            />
          )}
          {fixed && <p className="text-sm text-muted-foreground">{fixed}</p>}
          {splittable && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                aria-disabled={pending}
                onClick={() => {
                  if (pending) return;
                  onEdit();
                  setSplitFrom(partSetOf(payment));
                }}
              >
                {split ? "Change the split" : "Split the bill"}
              </Button>
              {split && (
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  aria-disabled={pending}
                  onClick={() => onSplit({ mode: "whole" })}
                >
                  Back to one part
                </Button>
              )}
            </div>
          )}
          {blocked ? (
            <>
              <p className="rounded-md bg-muted px-3.5 py-3 font-semibold">{blocked}</p>
              {payment.bill.status === "open" && (
                <Button type="button" variant="ready" size="lg" disabled>
                  Record payment
                </Button>
              )}
            </>
          ) : (
            part && (
              <>
                {split && (
                  <h3 className="border-t pt-3 text-lg font-bold">Pay part {part.index}</h3>
                )}
                <PaymentForm
                  key={part.id}
                  part={part}
                  isSplit={split}
                  owner={payment.bill.owner.name}
                  pending={pending}
                  refusal={paymentRefusal}
                  onEdit={onEdit}
                  onPay={onPay}
                />
              </>
            )
          )}
        </>
      )}
    </>
  );
}

/** What the bill comes to, what was already paid on it, and what is left. */
function Totals({ payment }: { payment: BillPayment }) {
  const { subtotal, discountTotal, total, paid, due } = payment;
  const made = paymentsOf(payment);
  return (
    <dl className="flex flex-col gap-1.5">
      {discountTotal > 0 && (
        <>
          <Row label="Subtotal" amount={subtotal} />
          <Row label="Discounts and free items" amount={-discountTotal} />
        </>
      )}
      <Row label="Total" amount={total} strong />
      {made.map(({ id, method, amount, tip, reference, takenBy }) => (
        <Row
          key={id}
          label={`Paid by ${METHOD_LABEL[method]}`}
          amount={amount}
          detail={
            <>
              {reference && `${reference} · `}Taken by {takenBy.name}
              {tip > 0 && (
                <>
                  {" "}
                  · tip <Money amount={santim(tip)} />
                </>
              )}
            </>
          }
        />
      ))}
      {paid > 0 && due > 0 && <Row label="Still due" amount={due} strong />}
    </dl>
  );
}

interface RowProps {
  label: string;
  amount: number;
  strong?: boolean;
  detail?: ReactNode;
}

const Row = ({ label, amount, strong, detail }: RowProps) => (
  <div className={strong ? "text-lg font-bold" : undefined}>
    <div className="flex items-baseline justify-between gap-3">
      <dt>{label}</dt>
      <dd>
        <Money amount={santim(amount)} />
      </dd>
    </div>
    {detail && <dd className="text-sm break-words text-muted-foreground">{detail}</dd>}
  </div>
);
