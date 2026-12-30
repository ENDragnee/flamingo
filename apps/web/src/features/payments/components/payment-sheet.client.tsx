"use client";

import { ApiError, type BillPayment } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { Sheet } from "@waldo/ui/components/sheet";
import { cn } from "@waldo/ui/lib/utils";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useBillPayment, useRecordPayment } from "../hooks/use-payment";
import {
  blockedText,
  METHOD_LABEL,
  partToPay,
  paymentsOf,
  type SentPayment,
} from "../view-models/payments";
import { PaymentForm } from "./payment-form.client";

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
 * locked, or what is owed and how it is paid. Keep it drawn while it is
 * closed: see `useRecordPayment`.
 */
export function PaymentSheet({ billId, label, open, onClose, finalFocus }: PaymentSheetProps) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const { payment, error } = useBillPayment(billId, open);
  const { pay, clear, pending, refusal } = useRecordPayment(billId, setOutcome);
  const name = payment?.bill.label ?? label;
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  const reset = () => {
    setOutcome(NOTHING_YET);
    clear();
  };

  return (
    <Sheet
      open={open}
      title={name ? `Take payment, ${name}` : "Take payment"}
      description={payment && `Bill #${payment.bill.number} · ${payment.bill.owner.name}`}
      finalFocus={finalFocus}
      onClose={() => {
        // Whether the money was recorded is about to be known.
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
          refusal={refusal}
          onEdit={reset}
          onPay={(sent) => {
            setOutcome(NOTHING_YET);
            pay(sent);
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
  refusal: Refusal | null;
  onEdit: () => void;
  onPay: (payment: SentPayment) => void;
}

function Contents({ payment, outcome, pending, refusal, onEdit, onPay }: ContentsProps) {
  const totals = useRef<HTMLDivElement>(null);
  const part = partToPay(payment);
  const blocked = blockedText(payment);

  // The form that had the focus is gone, or is the next part's.
  useLayoutEffect(() => {
    if (outcome.done) totals.current?.focus();
  }, [outcome.done]);

  return (
    <>
      <div ref={totals} tabIndex={-1} className="flex flex-col gap-3 outline-none">
        <Totals payment={payment} />
        {payment.parts.length > 1 && part && (
          <p className="flex items-baseline justify-between gap-3 font-semibold">
            <span>
              Part {part.index} of {payment.parts.length}
            </span>
            <Money amount={santim(part.amountDue)} />
          </p>
        )}
      </div>
      {/* With nothing to say it takes no room, and stays for what it says next. */}
      <div className={cn(!outcome.done && !outcome.refusal && "-mb-4")}>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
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
          <PaymentForm
            key={part.id}
            part={part}
            owner={payment.bill.owner.name}
            pending={pending}
            refusal={refusal}
            onEdit={onEdit}
            onPay={onPay}
          />
        )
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
