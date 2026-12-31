"use client";

import type { Folio as FolioView } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { useLayoutEffect, useRef, useState } from "react";
import { METHOD_LABEL } from "@/shared/payment-methods";
import type { VenueClock } from "@/shared/venue-clock";
import type { FolioPaying } from "../hooks/use-folio-payment";
import { folioErrorText } from "../view-models/folio";
import { FolioLines } from "./folio-lines.client";
import { ReverseLine } from "./reverse-line.client";
import { TakeFolioPayment } from "./take-folio-payment.client";

interface FolioProps {
  /** `undefined` until it is read, `null` while the booking has none. */
  folio: FolioView | null | undefined;
  error: unknown;
  paying: FolioPaying;
  staffId: string;
  clock: VenueClock;
}

/**
 * The guest's folio (FEATURE-0611, task 11.1; EPIC-06/D16, D26): its lines in
 * the order posted and the balance due. A closed one can only be read.
 */
export function Folio({ folio, error, ...props }: FolioProps) {
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        {folioErrorText(error)}
      </p>
    );
  }
  if (folio === undefined) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }
  return folio && <FolioSection key={folio.id} folio={folio} {...props} />;
}

interface FolioSectionProps {
  folio: FolioView;
  paying: FolioPaying;
  staffId: string;
  clock: VenueClock;
}

function FolioSection({ folio, paying, staffId, clock }: FolioSectionProps) {
  // Focus goes here once a sheet's button is gone. The section itself would pass it on to its first button.
  const due = useRef<HTMLParagraphElement>(null);
  /** The line whose "Reverse" sheet is open. */
  const [reversing, setReversing] = useState<string | null>(null);
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setReversing(null), []);
  const { pendingCharge, status } = folio;
  return (
    <section aria-label="Folio" className="flex flex-col gap-4 rounded-lg border bg-card p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Folio</h2>
        {status === "closed" && <Badge>Closed</Badge>}
      </header>
      <FolioLines folio={folio} clock={clock} due={due} onReverse={setReversing} />
      {pendingCharge && (
        <p className="rounded-md bg-preparing-soft px-3.5 py-2.5 font-medium text-preparing">
          Waiting for the guest: <Money amount={santim(pendingCharge.amount)} /> by{" "}
          {METHOD_LABEL[pendingCharge.method]}.
        </p>
      )}
      <TakeFolioPayment folio={folio} paying={paying} due={due} />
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
