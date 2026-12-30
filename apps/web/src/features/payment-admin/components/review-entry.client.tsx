"use client";

import type { PaymentReviewEntry } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useMarkReviewed } from "../hooks/use-payment-review";
import { METHOD_LABEL } from "../view-models/labels";
import { entryName, FLAG, paidFor, toGiveBack } from "../view-models/review";

interface ReviewEntryProps {
  entry: PaymentReviewEntry;
  clock: VenueClock;
  onOutcome: (outcome: QueueOutcome) => void;
}

/** One payment to check: when, what it paid, how much, why it is listed, and "Mark reviewed". */
export function ReviewEntry({ entry, clock, onOutcome }: ReviewEntryProps) {
  const { markReviewed, pending, refusal } = useMarkReviewed(entry, onOutcome);
  const { at, method, amount, tip, reference, manualReason, takenBy } = entry.payment;
  const { label, kind } = paidFor(entry);
  const flag = FLAG[entry.flag];
  const owed = toGiveBack(entry);

  return (
    <li className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-2 p-4 min-[640px]:grid-cols-[6rem_minmax(0,1fr)_auto]">
      <div>
        <time dateTime={at} className="block text-lg leading-6 font-bold">
          {clock.time(at)}
        </time>
        <span className="block text-sm text-muted-foreground">{clock.date(at)}</span>
      </div>
      <div className="min-w-0 break-words">
        <p>
          <b>{label}</b> <Badge tone={flag.tone}>{flag.label}</Badge>
        </p>
        <p className="text-sm text-muted-foreground">
          {kind} · Taken by {takenBy.name}
        </p>
        {reference && <p className="mt-1">Reference: {reference}</p>}
        {manualReason && <p>Reason: {manualReason}</p>}
        {owed && (
          <p className="mt-2 rounded-md bg-destructive-soft px-3 py-2 text-sm">
            <b>Give {owed} back to the guest.</b> It came in on top of what was owed. Return it in
            cash or on the provider&apos;s own site: nothing is refunded from here.
          </p>
        )}
      </div>
      <div className="col-start-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 min-[640px]:col-start-3 min-[640px]:flex-col min-[640px]:items-end min-[640px]:justify-start">
        <div className="min-[640px]:text-right">
          <p className="font-semibold">
            {METHOD_LABEL[method]} <Money amount={santim(amount)} />
          </p>
          {tip > 0 && (
            <p className="text-sm text-muted-foreground">
              Tip <Money amount={santim(tip)} />
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={() => {
            if (pending) return;
            onOutcome({ done: null, refusal: null });
            markReviewed();
          }}
        >
          {pending ? "Saving…" : "Mark reviewed"}{" "}
          <span className="sr-only">{entryName(entry)}</span>
        </Button>
      </div>
      {refusal && (
        <p role="alert" className="col-span-full text-sm font-medium text-destructive">
          {refusal.message}
        </p>
      )}
    </li>
  );
}
