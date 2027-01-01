"use client";

import type { Reservation } from "@waldo/api-client";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState } from "react";
import { FormNote } from "@/shared/form-parts.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useChangeReservation, usePlaces } from "../hooks/use-reservation-form";
import {
  changedText,
  changeOf,
  draftOf,
  saysTheSame,
  type ReservationDraft,
} from "../view-models/reservation-form";
import { RESERVATION_STATUS } from "../view-models/reservations";
import { FORM_SHEET_CLASSES, ReservationForm } from "./reservation-form.client";

interface ChangeReservationProps {
  /** The one being changed, as it was when "Change" was tapped; `null` for none. */
  chosen: Reservation | null;
  /** The list it was in, as it is now. */
  reservations: readonly Reservation[] | undefined;
  clock: VenueClock;
  seesTables: boolean;
  onClose: () => void;
  onOutcome: (outcome: QueueOutcome) => void;
}

/**
 * "Change" on a booked reservation (FEATURE-0502, task 2.8; EPIC-05/D7). The
 * list has one sheet for all its rows, so that it stays when a change made
 * elsewhere takes the row away.
 */
export function ChangeReservation({ chosen, onClose, ...rest }: ChangeReservationProps) {
  const [busy, setBusy] = useState(false);
  const close = () => {
    // Whether it went through is about to be known.
    if (!busy) onClose();
  };
  return (
    <Sheet
      open={chosen !== null}
      title="Change the reservation"
      description={chosen?.guestName}
      className={FORM_SHEET_CLASSES}
      onClose={close}
    >
      {chosen && (
        <ChangeForm key={chosen.id} {...rest} chosen={chosen} onClose={onClose} onBusy={setBusy} />
      )}
    </Sheet>
  );
}

interface ChangeFormProps extends ChangeReservationProps {
  chosen: Reservation;
  onBusy: (busy: boolean) => void;
}

function ChangeForm({
  chosen,
  reservations,
  clock,
  seesTables,
  onClose,
  onOutcome,
  onBusy,
}: ChangeFormProps) {
  /** What was typed and what it started from. Until then the form follows the saved one. */
  const [typed, setTyped] = useState<{ draft: ReservationDraft; from: Reservation } | null>(null);
  const places = usePlaces(seesTables);
  const now = reservations?.find(({ id }) => id === chosen.id);
  const reservation = now ?? chosen;
  const done = (text: string) => {
    onClose();
    onOutcome({ done: text, refusal: null });
  };
  const change = useChangeReservation(chosen.id, clock, {
    onDone: done,
    onStale: () => setTyped(null),
  });
  const { pending } = change;
  useLayoutEffect(() => {
    onBusy(pending);
    return () => onBusy(false);
  }, [pending, onBusy]);

  if (!pending && reservations && !now) {
    return (
      <FormNote>
        This reservation was changed meanwhile and is no longer in this list. Look for it under
        another day.
      </FormNote>
    );
  }
  if (!pending && reservation.status !== "booked") {
    return (
      <FormNote>
        This reservation is now marked “{RESERVATION_STATUS[reservation.status].label}”, so it
        can&apos;t be changed.
      </FormNote>
    );
  }

  const from = typed?.from ?? reservation;
  return (
    <ReservationForm
      label="Change the reservation"
      submitLabel="Save changes"
      draft={typed?.draft ?? draftOf(reservation, clock)}
      onChange={(draft) => setTyped({ draft, from })}
      places={places}
      defaultMinutes={null}
      saving={{
        ...change,
        // The version keeps a second copy out, so what was typed may be edited.
        unanswered: false,
        send: (details) => {
          if (!saysTheSame(details, reservation, clock)) {
            change.send(changeOf(details, from));
          } else if (reservation.version === from.version) {
            onClose();
          } else {
            // One whose answer was lost has gone through.
            done(changedText(reservation, clock));
          }
        },
      }}
      onClose={onClose}
    />
  );
}
