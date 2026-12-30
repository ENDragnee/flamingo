"use client";

import { Button } from "@waldo/ui/components/button";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useBillLines, useBillPayment, useDecideAdjustment } from "../hooks/use-payment";
import {
  adjustmentText,
  canAdjust,
  namesLines,
  waitingOf,
  type SentDecision,
} from "../view-models/adjustments";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface AdjustmentApprovalsProps {
  billId: string;
  /** The bill is open and something was ordered: only then can anything wait. */
  payable: boolean;
}

/**
 * The discounts above the limit, for admin to approve or decline on the bill
 * their notification opens (FEATURE-0404, task 4.5; EPIC-04/D5, D15). It takes
 * no room while nothing waits, and stays to say what was decided.
 */
export function AdjustmentApprovals({ billId, payable }: AdjustmentApprovalsProps) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const { payment, error } = useBillPayment(billId, payable);
  const { send, clear, pending, refusal } = useDecideAdjustment(billId, setOutcome);
  const waiting = payment && canAdjust(payment) ? waitingOf(payment) : [];
  const { lines } = useBillLines(billId, payment !== undefined && namesLines(payment));
  const place = useRef<HTMLElement>(null);
  const id = useId();
  const refused = outcome.refusal ?? refusal?.message ?? null;

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);
  // The button that had the focus is gone.
  useLayoutEffect(() => {
    if (outcome.done || outcome.refusal) place.current?.focus();
  }, [outcome]);

  const decide = (decision: SentDecision) => {
    if (pending) return;
    setOutcome(NOTHING_YET);
    clear();
    send(decision);
  };

  return (
    <section
      ref={place}
      tabIndex={-1}
      aria-label="Discounts to approve"
      className={
        waiting.length > 0 || outcome.done || refused || (payable && error)
          ? "flex flex-col gap-2 border-t pt-3 outline-none"
          : "sr-only"
      }
    >
      {payable && error && (
        <p role="alert" className="font-medium text-destructive">
          Couldn&apos;t load the discounts on this bill. Reload the page to try again.
        </p>
      )}
      <Outcome done={outcome.done} refusal={refused} />
      {waiting.length > 0 && (
        <>
          <h3 id={id} className="font-semibold">
            Waiting for your approval
          </h3>
          <ul aria-labelledby={id} className="flex flex-col gap-2">
            {waiting.map((adjustment) => {
              const text = adjustmentText(adjustment, lines);
              return (
                <li
                  key={adjustment.id}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-waiting-soft px-3.5 py-3"
                >
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="font-semibold break-words text-waiting">{text}</p>
                    <p className="text-sm break-words">
                      {adjustment.reason} · {adjustment.requestedBy.name}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    aria-disabled={pending}
                    onClick={() => decide({ id: adjustment.id, decision: "decline" })}
                  >
                    Decline <span className="sr-only">{text}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ready"
                    aria-disabled={pending}
                    onClick={() => decide({ id: adjustment.id, decision: "approve" })}
                  >
                    Approve <span className="sr-only">{text}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
