"use client";

import { Badge } from "@waldo/ui/components/badge";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { venueClock } from "@/shared/venue-clock";
import { usePaymentReview } from "../hooks/use-payment-review";
import { ReviewEntry } from "./review-entry.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * The payments admin checks (FEATURE-0410, task 10.10; EPIC-04/D10): those
 * entered by hand and overpayments, oldest first, until each is reviewed.
 */
export function PaymentReview({ timeZone }: { timeZone: string }) {
  const { entries, error } = usePaymentReview();
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);
  // A reviewed payment takes the focused button with it. The page stays where
  // it was scrolled to, for the next one.
  useLayoutEffect(() => {
    const said = outcome.done ?? outcome.refusal;
    if (said && document.activeElement === document.body) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [entries, outcome]);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the payments to review. Reload the page to try again.
      </p>
    );
  }
  if (!entries) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="scroll-mt-28 text-lg font-bold outline-none"
        >
          Payments to review
        </h2>
        {entries.length > 0 && <Badge tone="waiting">{entries.length} to review</Badge>}
      </header>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          Nothing to review. Payments entered by hand and overpayments show here.
        </p>
      ) : (
        <ol aria-labelledby={headingId} className="divide-y rounded-lg border bg-card">
          {entries.map((entry) => (
            <ReviewEntry
              key={entry.payment.id}
              entry={entry}
              clock={clock}
              onOutcome={setOutcome}
            />
          ))}
        </ol>
      )}
    </section>
  );
}
