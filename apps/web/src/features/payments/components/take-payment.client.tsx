"use client";

import { Button } from "@waldo/ui/components/button";
import { useLayoutEffect, useRef, useState } from "react";
import { PaymentSheet } from "./payment-sheet.client";

interface TakePaymentProps {
  billId: string;
  /** The bill is open and something was ordered. The sheet outlives it, to say what was paid. */
  payable: boolean;
}

/** "Take payment" on a bill's own screen. */
export function TakePayment({ billId, payable }: TakePaymentProps) {
  const [open, setOpen] = useState(false);
  // The button is gone once the bill is paid, so focus comes back to its place.
  const place = useRef<HTMLDivElement>(null);
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <div ref={place} tabIndex={-1} className="flex flex-col outline-none">
      {payable && (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Take payment
        </Button>
      )}
      <PaymentSheet billId={billId} open={open} onClose={() => setOpen(false)} finalFocus={place} />
    </div>
  );
}
