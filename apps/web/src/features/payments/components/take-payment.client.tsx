"use client";

import { Button } from "@waldo/ui/components/button";
import { useLayoutEffect, useRef, useState } from "react";
import { AdjustmentApprovals } from "./adjustment-approvals.client";
import { PaymentSheet } from "./payment-sheet.client";

interface TakePaymentProps {
  billId: string;
  /** The bill is open and something was ordered. The sheet outlives it, to say what was paid. */
  payable: boolean;
  /** They decide on the discounts above the limit (EPIC-04/D5). */
  approves: boolean;
  /** They may charge a bill to a guest's room (EPIC-06/D19). */
  chargesRooms: boolean;
  timeZone: string;
}

/** "Take payment" on a bill's own screen, and for admin the discounts to approve. */
export function TakePayment({
  billId,
  payable,
  approves,
  chargesRooms,
  timeZone,
}: TakePaymentProps) {
  const [open, setOpen] = useState(false);
  // The button is gone once the bill is paid, so focus comes back to its place.
  const place = useRef<HTMLDivElement>(null);
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <div ref={place} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      {approves && <AdjustmentApprovals billId={billId} payable={payable} />}
      {payable && (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          Take payment
        </Button>
      )}
      <PaymentSheet
        billId={billId}
        chargesRooms={chargesRooms}
        timeZone={timeZone}
        open={open}
        onClose={() => setOpen(false)}
        finalFocus={place}
      />
    </div>
  );
}
