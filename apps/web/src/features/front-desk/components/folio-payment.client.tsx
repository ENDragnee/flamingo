"use client";

import type { Folio } from "@waldo/api-client";
import { cn } from "@waldo/ui/lib/utils";
import { Outcome } from "@/shared/panel-form.client";
import type { FolioPaying } from "../hooks/use-folio-payment";
import { FolioPaymentForm } from "./folio-payment-form.client";

interface FolioPaymentStepProps {
  folio: Folio;
  paying: FolioPaying;
  /** What the choice of methods asks. */
  legend: string;
}

/** The payment form in a sheet, under what became of the last payment or charge. */
export function FolioPaymentStep({ folio, paying, legend }: FolioPaymentStepProps) {
  return (
    <>
      <PaymentOutcome paying={paying} />
      <FolioPaymentForm
        folio={folio}
        legend={legend}
        draft={paying.draft}
        cardReason={paying.cardReason}
        charging={paying.charging}
        refusal={paying.refusal}
        pending={paying.pending}
        unanswered={paying.unanswered}
        onEdit={paying.edit}
        onSend={paying.send}
        onSendAgain={paying.sendAgain}
      />
    </>
  );
}

/** With nothing to say it takes no room, and stays for what it says next. */
export function PaymentOutcome({ paying: { outcome } }: { paying: Pick<FolioPaying, "outcome"> }) {
  return (
    <div className={cn(!outcome.done && !outcome.refusal && "-mb-4")}>
      <Outcome done={outcome.done} refusal={outcome.refusal} />
    </div>
  );
}
