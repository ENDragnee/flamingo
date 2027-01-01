"use client";

import type { Reservation } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState, type RefObject } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { Seater } from "@/shared/seat-reservation";
import type { VenueClock } from "@/shared/venue-clock";
import { useEndReservation } from "../hooks/use-reservations";
import { closingName, leftRefusalStands } from "../view-models/closing";
import { canChange } from "../view-models/reservation-form";
import { canSeat } from "../view-models/seating";
import { CloseForm } from "./close-form.client";
import { SeatReservation } from "./seat-reservation.client";

interface ReservationActionsProps {
  reservation: Reservation;
  clock: VenueClock;
  mayClose: boolean;
  maySeat: boolean;
  seater: Seater;
  now: number;
  /** Where focus goes once an action's button is gone. */
  row: RefObject<HTMLElement | null>;
  onOutcome: (outcome: QueueOutcome) => void;
  /** Opens the form to change it, for whoever may book. */
  onChange?: (() => void) | undefined;
}

/**
 * What staff can do with one reservation: close or seat one that is booked
 * (FEATURE-0504, task 4.6; FEATURE-0503, task 3.6), or say that a seated party
 * left without ordering. The API decides; this only leaves out what the person
 * may never do, and seating before or after its time.
 */
export function ReservationActions({
  reservation,
  clock,
  mayClose,
  maySeat,
  seater,
  now,
  row,
  onOutcome,
  onChange,
}: ReservationActionsProps) {
  const [closing, setClosing] = useState(false);
  const { end, clear, pending, refusal, error } = useEndReservation(reservation, (outcome) => {
    setClosing(false);
    onOutcome(outcome);
    row.current?.focus();
  });
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setClosing(false), []);

  const { status, guestName } = reservation;
  const closable = mayClose && status === "booked";
  const leavable = maySeat && status === "seated";
  const change = canChange(reservation) ? onChange : undefined;
  // Every row has the same buttons, so their names say whose.
  const which = <span className="sr-only">{guestName}</span>;

  return (
    <>
      {(mayClose || maySeat || change) && (
        <div className="col-start-2 -col-end-1 flex flex-wrap gap-2 empty:hidden sm:justify-end">
          {change && (
            <Button
              type="button"
              variant="outline"
              aria-disabled={pending !== null}
              onClick={() => {
                if (!pending) change();
              }}
            >
              Change {which}
            </Button>
          )}
          {closable && (
            <Button
              type="button"
              variant="outline"
              // Not `disabled`, which would drop the keyboard's focus.
              aria-disabled={pending !== null}
              onClick={() => {
                if (pending) return;
                clear();
                setClosing(true);
              }}
            >
              Close {which}
            </Button>
          )}
          {maySeat && (
            <SeatReservation
              booking={reservation}
              offered={canSeat(reservation, now)}
              seater={seater}
              returnFocus={row}
              onOutcome={(outcome) => {
                onOutcome(outcome);
                row.current?.focus();
              }}
            >
              Seat {which}
            </SeatReservation>
          )}
          {leavable && (
            <Button
              type="button"
              variant="outline"
              aria-disabled={pending !== null}
              onClick={() => {
                if (!pending) end({ kind: "left" });
              }}
            >
              {pending === "left" ? "Saving…" : "Left without ordering"} {which}
            </Button>
          )}
        </div>
      )}
      <p
        role="alert"
        className="col-start-2 -col-end-1 text-sm font-medium text-destructive empty:hidden sm:text-right"
      >
        {!closing && leftRefusalStands(status, error) ? refusal?.message : null}
      </p>
      <Sheet
        open={closing}
        title="Close this reservation?"
        description={closingName(reservation, clock)}
        finalFocus={row}
        onClose={() => {
          // Whether it went through is about to be known.
          if (pending) return;
          clear();
          setClosing(false);
        }}
      >
        <CloseForm
          pending={pending !== null}
          refusal={refusal}
          onEdit={clear}
          onClose={end}
          onKeep={() => {
            clear();
            setClosing(false);
          }}
        />
      </Sheet>
    </>
  );
}
