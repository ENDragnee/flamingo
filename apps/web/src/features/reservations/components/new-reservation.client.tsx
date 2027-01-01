"use client";

import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useDefaultMinutes, useNewReservation, usePlaces } from "../hooks/use-reservation-form";
import { newDraft } from "../view-models/reservation-form";
import {
  FORM_SHEET_CLASSES,
  ReservationForm,
  type ReservationSaving,
} from "./reservation-form.client";

interface NewReservationProps {
  clock: VenueClock;
  /** What became of it, said above the list. */
  onOutcome: (outcome: QueueOutcome) => void;
}

/** "New reservation" (FEATURE-0502, task 2.8), for whoever may book and read the tables. */
export function NewReservation({ clock, onOutcome }: NewReservationProps) {
  const [open, setOpen] = useState(false);
  const saving = useNewReservation(clock, (outcome) => {
    setOpen(false);
    onOutcome(outcome);
  });
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOpen(false), []);
  const close = () => {
    // Whether it went through is about to be known.
    if (!saving.pending) setOpen(false);
  };

  return (
    <>
      <Button
        type="button"
        className="self-start"
        onClick={() => {
          saving.clear();
          onOutcome({ done: null, refusal: null });
          setOpen(true);
        }}
      >
        New reservation
      </Button>
      <Sheet open={open} title="New reservation" className={FORM_SHEET_CLASSES} onClose={close}>
        <NewForm clock={clock} saving={saving} onClose={close} />
      </Sheet>
    </>
  );
}

interface NewFormProps {
  clock: VenueClock;
  saving: ReservationSaving;
  onClose: () => void;
}

/** Starts anew each time the sheet opens. */
function NewForm({ clock, saving, onClose }: NewFormProps) {
  const [draft, setDraft] = useState(() => newDraft(new Date(), clock));
  const places = usePlaces(true);
  const defaultMinutes = useDefaultMinutes();
  return (
    <ReservationForm
      label="New reservation"
      submitLabel="Save reservation"
      draft={draft}
      onChange={setDraft}
      places={places}
      defaultMinutes={defaultMinutes}
      saving={saving}
      onClose={onClose}
    />
  );
}
