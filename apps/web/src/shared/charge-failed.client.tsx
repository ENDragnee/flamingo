"use client";

import type { Charge } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { failureText } from "./charges";
import { useFocusWhenLost } from "./form-parts.client";
import { METHOD_LABEL } from "./payment-methods";

interface ChargeFailedProps {
  charge: Charge;
  /** What it was for: "The bill", "The folio". */
  target: string;
}

/** Why the last charge took nothing, over the form that tries again or takes it another way. */
export function ChargeFailed({ charge, target }: ChargeFailedProps) {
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
        {phoneMasked && ` from ${phoneMasked}`} was not taken. {target} is still due: try again, or
        take it another way.
      </p>
    </div>
  );
}
