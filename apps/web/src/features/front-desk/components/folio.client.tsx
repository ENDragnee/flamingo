"use client";

import type { BookingWithContact, Folio as FolioView, FolioLine } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { METHOD_LABEL } from "@/shared/payment-methods";
import { venueClock, type VenueClock } from "@/shared/venue-clock";
import { useFolio } from "../hooks/use-folio";
import { canReverse, folioPaymentRefusalOf, postedByText } from "../view-models/folio";
import { ReverseLine } from "./reverse-line.client";
import { TakeFolioPayment } from "./take-folio-payment.client";

interface FolioProps {
  booking: BookingWithContact;
  staffId: string;
  timeZone: string;
}

/**
 * The guest's folio (FEATURE-0611, task 11.1; EPIC-06/D16, D26): its lines in
 * the order posted and the balance due. A closed one can only be read.
 */
export function Folio({ booking, staffId, timeZone }: FolioProps) {
  const { folio, error } = useFolio(booking, staffId);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the folio: {folioPaymentRefusalOf(error).message}
      </p>
    );
  }
  if (folio === undefined) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }
  return folio && <FolioSection key={folio.id} folio={folio} staffId={staffId} clock={clock} />;
}

interface FolioSectionProps {
  folio: FolioView;
  staffId: string;
  clock: VenueClock;
}

function FolioSection({ folio, staffId, clock }: FolioSectionProps) {
  // Focus goes here once a sheet's button is gone. The section itself would pass it on to its first button.
  const due = useRef<HTMLParagraphElement>(null);
  /** The line whose "Reverse" sheet is open. */
  const [reversing, setReversing] = useState<string | null>(null);
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setReversing(null), []);
  const { lines, balance, pendingCharge, status } = folio;
  return (
    <section aria-label="Folio" className="flex flex-col gap-4 rounded-lg border bg-card p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Folio</h2>
        {status === "closed" && <Badge>Closed</Badge>}
      </header>
      <ol aria-label="Folio lines" className="flex flex-col divide-y border-y">
        {lines.map((line) => (
          <Line
            key={line.id}
            line={line}
            clock={clock}
            {...(canReverse(folio, line) && { onReverse: () => setReversing(line.id) })}
          />
        ))}
      </ol>
      <p
        ref={due}
        tabIndex={-1}
        className="flex items-baseline justify-between gap-3 font-bold outline-none"
      >
        <span>Balance due</span> <Money amount={santim(balance)} className="text-xl" />
      </p>
      {pendingCharge && (
        <p className="rounded-md bg-preparing-soft px-3.5 py-2.5 font-medium text-preparing">
          Waiting for the guest: <Money amount={santim(pendingCharge.amount)} /> by{" "}
          {METHOD_LABEL[pendingCharge.method]}.
        </p>
      )}
      <TakeFolioPayment folio={folio} staffId={staffId} due={due} />
      <ReverseLine
        folio={folio}
        lineId={reversing}
        staffId={staffId}
        due={due}
        onClose={() => setReversing(null)}
      />
    </section>
  );
}

interface LineProps {
  line: FolioLine;
  clock: VenueClock;
  /** Only for a line that can be reversed. */
  onReverse?: () => void;
}

function Line({ line, clock, onReverse }: LineProps) {
  const { description, amount, postedAt, reason, reversed } = line;
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 font-semibold break-words">
          {description} {reversed && <Badge tone="trouble">Reversed</Badge>}
        </span>{" "}
        <Money amount={santim(amount)} className={cn(reversed && "text-muted-foreground")} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-sm break-words text-muted-foreground">
          <p>
            {clock.date(postedAt)}, {clock.time(postedAt)} · {postedByText(line)}
          </p>
          {reason && <p>Reason: {reason}</p>}
        </div>
        {onReverse && (
          <Button type="button" variant="outline" size="sm" onClick={onReverse}>
            Reverse <span className="sr-only">{description}</span>
          </Button>
        )}
      </div>
    </li>
  );
}
