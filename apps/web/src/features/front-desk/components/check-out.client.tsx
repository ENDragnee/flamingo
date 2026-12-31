"use client";

import type { BookingWithContact, Folio } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState, type RefObject } from "react";
import { FormAlert, useFocusWhenLost } from "@/shared/form-parts.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useCheckOut } from "../hooks/use-check-out";
import type { FolioPaying } from "../hooks/use-folio-payment";
import { checkOutRefusalText, isSettled } from "../view-models/check-out";
import { closingName } from "../view-models/closing";
import { folioErrorText } from "../view-models/folio";
import { FolioLines } from "./folio-lines.client";
import { FolioPaymentStep, PaymentOutcome } from "./folio-payment.client";
import { FORM_SHEET_CLASSES } from "./new-booking.client";

interface CheckOutProps {
  booking: BookingWithContact;
  staffId: string;
  /** The guest's folio as last read; `null` for someone who may not see it. */
  folio: { view: Folio | null | undefined; error: unknown; clock: VenueClock } | null;
  paying: FolioPaying;
  /** Where focus goes once the button is gone. */
  details: RefObject<HTMLElement | null>;
}

/**
 * "Check out" for a guest who is in (FEATURE-0611, task 11.2; EPIC-06/D13,
 * D26): the folio, the payment of what is due, then the check-out.
 */
export function CheckOut({ booking, staffId, folio, paying, details }: CheckOutProps) {
  const [outcome, setOutcome] = useState<QueueOutcome | null>(null);
  const checkOut = useCheckOut(booking, {
    folio: folio?.view,
    staffId,
    onDone: (became) => {
      setOutcome(became);
      paying.close();
    },
  });
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOutcome(null), []);

  const isIn = booking.status === "checked_in" && !outcome;
  const close = () => {
    // Whether it went through is about to be known.
    if (!checkOut.pending) paying.close();
  };

  return (
    <>
      {isIn && (
        <Button
          type="button"
          onClick={() => {
            // With no answer it may be done: the sheet goes on from there.
            if (!checkOut.unanswered) checkOut.clear();
            paying.open("check_out");
          }}
        >
          Check out
        </Button>
      )}
      <output className="font-semibold break-words text-ready empty:hidden">{outcome?.done}</output>
      <Sheet
        open={paying.sheet === "check_out"}
        title="Check out"
        description={closingName(booking)}
        className={FORM_SHEET_CLASSES}
        {...(!isIn && { finalFocus: details })}
        onClose={close}
      >
        {isIn || checkOut.pending ? (
          <Steps folio={folio} paying={paying} checkOut={checkOut} />
        ) : (
          <AlreadyOut booking={booking} unanswered={checkOut.unanswered} onClose={close} />
        )}
      </Sheet>
    </>
  );
}

interface StepsProps extends Pick<CheckOutProps, "folio" | "paying"> {
  checkOut: ReturnType<typeof useCheckOut>;
}

function Steps({ folio, paying, checkOut }: StepsProps) {
  const refusal = checkOut.error && (
    <FormAlert>{checkOutRefusalText(checkOut.error, { takesPayments: folio !== null })}</FormAlert>
  );

  if (!folio) {
    return (
      <>
        <p>
          You can&apos;t see this guest&apos;s folio. They can be checked out only when nothing is
          due on it.
        </p>
        <Confirm checkOut={checkOut} waits={false} />
        {refusal}
      </>
    );
  }
  const { view, error, clock } = folio;
  if (error) return <FormAlert>{folioErrorText(error)}</FormAlert>;
  if (!view)
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;

  // A payment that got no answer is settled first: it may have been taken.
  const settled = isSettled(view) && !paying.unanswered;
  const due = etb(santim(view.balance));
  return (
    <>
      <FolioLines folio={view} clock={clock} />
      {settled ? (
        <>
          <PaymentOutcome paying={paying} />
          <Confirm checkOut={checkOut} waits={paying.pending} />
          {refusal}
        </>
      ) : (
        <>
          {refusal}
          {paying.paid && !view.pendingCharge && !paying.unanswered ? (
            <>
              <PaymentOutcome paying={paying} />
              {/* Asked for again, so a second tap on the last payment can't take the rest. */}
              <Button
                type="button"
                variant="outline"
                size="lg"
                aria-disabled={paying.pending}
                onClick={() => {
                  if (!paying.pending) paying.begin();
                }}
              >
                Take payment of {due}
              </Button>
            </>
          ) : (
            <FolioPaymentStep
              folio={view}
              paying={{
                ...paying,
                send: (payment) => {
                  // What was due then is being paid now.
                  checkOut.clear();
                  paying.send(payment);
                },
              }}
              legend={`Take payment of ${due} by`}
            />
          )}
        </>
      )}
    </>
  );
}

interface ConfirmProps {
  checkOut: ReturnType<typeof useCheckOut>;
  /** A payment is still being sent or read. */
  waits: boolean;
}

function Confirm({ checkOut: { pending, unanswered, send }, waits }: ConfirmProps) {
  // It takes the payment form's place.
  const note = useFocusWhenLost<HTMLParagraphElement>();
  return (
    <>
      <p ref={note} tabIndex={-1} className="text-sm text-muted-foreground outline-none">
        After check-out the folio is closed, and the room goes to housekeeping as Needs cleaning.
      </p>
      <Button
        type="button"
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending || waits}
        onClick={() => {
          if (!pending && !waits) send();
        }}
      >
        {pending ? "Checking out…" : unanswered ? "Try again" : "Check out"}
      </Button>
    </>
  );
}

interface AlreadyOutProps {
  booking: BookingWithContact;
  unanswered: boolean;
  onClose: () => void;
}

/** The guest is out, by a request whose answer was lost or by someone else's. */
function AlreadyOut({ booking, unanswered, onClose }: AlreadyOutProps) {
  const note = useFocusWhenLost<HTMLOutputElement>();
  return (
    <>
      <output ref={note} tabIndex={-1} className="font-semibold outline-none">
        {unanswered
          ? `No answer came, but ${booking.guest.fullName} is checked out.`
          : `${booking.guest.fullName} is checked out already.`}
      </output>
      <Button type="button" variant="outline" onClick={onClose}>
        Close
      </Button>
    </>
  );
}
