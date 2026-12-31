"use client";

import type { Folio } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import type { RefObject } from "react";
import type { FolioPaying } from "../hooks/use-folio-payment";
import { FolioPaymentStep } from "./folio-payment.client";

interface TakeFolioPaymentProps {
  folio: Folio;
  paying: FolioPaying;
  /** Where focus goes when the button may be gone. */
  due: RefObject<HTMLElement | null>;
}

/**
 * "Take a payment" on the folio (FEATURE-0611, task 11.1; EPIC-06/D17): taken
 * by staff, or charged through the provider. Once it is paid the sheet closes
 * and the page says so, so a second tap can't take the rest of the balance.
 */
export function TakeFolioPayment({ folio, paying, due }: TakeFolioPaymentProps) {
  const { sheet, outcome, unanswered } = paying;
  const payable = folio.status === "open" && (folio.balance > 0 || folio.pendingCharge !== null);

  return (
    <>
      {(payable || unanswered) && (
        <Button type="button" className="self-start" onClick={() => paying.open("payment")}>
          {folio.pendingCharge ? "See the charge" : "Take a payment"}
        </Button>
      )}
      <output className="font-semibold break-words text-ready empty:hidden">
        {!sheet && outcome.done}
      </output>
      <p role="alert" className="font-medium text-destructive empty:hidden">
        {!sheet && outcome.refusal}
      </p>
      <Sheet
        open={sheet === "payment"}
        title="Take a payment"
        description={`${folio.booking.guest.fullName}${folio.booking.room ? `, room ${folio.booking.room.number}` : ""}`}
        {...((outcome.done || outcome.refusal || !payable) && { finalFocus: due })}
        onClose={paying.close}
      >
        <FolioPaymentStep folio={folio} paying={paying} legend="How does the guest pay?" />
      </Sheet>
    </>
  );
}
