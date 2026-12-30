"use client";

import type { Charge } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { failureText } from "../view-models/charges";
import { METHOD_LABEL } from "../view-models/payments";
import { useFocusWhenLost } from "./form-parts.client";

interface ChargeFailedProps {
  charge: Charge;
  /** The bill has other parts. */
  isSplit: boolean;
}

/** Why the part's last charge took nothing, over the form that tries again or takes it another way. */
export function ChargeFailed({ charge, isSplit }: ChargeFailedProps) {
  const { amount, method, phoneMasked } = charge;
  const box = useFocusWhenLost<HTMLDivElement>();
  return (
    <div
      ref={box}
      role="alert"
      tabIndex={-1}
      className="flex flex-col gap-1 rounded-md bg-destructive-soft px-3.5 py-3 outline-none"
    >
      <p className="font-bold text-destructive">{failureText(charge)}</p>
      <p>
        <Money amount={santim(amount)} /> by {METHOD_LABEL[method]}
        {phoneMasked && ` from ${phoneMasked}`} was not taken. {isSplit ? "This part" : "The bill"}{" "}
        is still due: try again, or take it another way.
      </p>
    </div>
  );
}
