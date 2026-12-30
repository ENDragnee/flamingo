"use client";

import type { BookingWithContact } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { Field, invalid } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useCloseBooking } from "../hooks/use-booking-form";
import { CLOSINGS, closingName, readClosing, type Ending } from "../view-models/closing";

interface CloseBookingProps {
  booking: BookingWithContact;
  /** Where focus goes once the button is gone. */
  details: RefObject<HTMLElement | null>;
}

/** "Cancel or no-show" on a booking that is still booked (FEATURE-0609, task 9.2; EPIC-06/D10). */
export function CloseBooking({ booking, details }: CloseBookingProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<QueueOutcome | null>(null);
  const closing = useCloseBooking(booking, (became) => {
    setOutcome(became);
    setOpen(false);
  });
  // Next keeps this screen when it is left.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setOutcome(null);
    },
    [],
  );
  const keep = () => {
    // Whether it went through is about to be known.
    if (!closing.pending) setOpen(false);
  };

  return (
    <>
      {booking.status === "booked" && !outcome && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            closing.clear();
            setOpen(true);
          }}
        >
          Cancel or no-show
        </Button>
      )}
      <output className="font-semibold text-ready empty:hidden">{outcome?.done}</output>
      {outcome?.refusal && (
        <p role="alert" className="font-medium text-destructive">
          {outcome.refusal}
        </p>
      )}
      <Sheet
        open={open}
        title="Cancel or no-show"
        description={closingName(booking)}
        {...(outcome && { finalFocus: details })}
        onClose={keep}
      >
        <CloseForm closing={closing} onKeep={keep} />
      </Sheet>
    </>
  );
}

interface CloseFormProps {
  closing: ReturnType<typeof useCloseBooking>;
  onKeep: () => void;
}

function CloseForm({ closing, onKeep }: CloseFormProps) {
  const { pending, unanswered, refusal } = closing;
  const [kind, setKind] = useState<Ending["kind"] | null>(null);
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState(false);
  const firstChoice = useRef<HTMLInputElement>(null);
  const id = useId();
  const noteId = `${id}-note`;
  const noteError = kind === "cancelled" ? refusal?.fields["note"] : undefined;
  // With no answer it may be closed already: only the same request can go again.
  const locked = pending || unanswered;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const ending = readClosing(kind, note);
    if (ending) {
      closing.send(ending);
      return;
    }
    setMissing(true);
    firstChoice.current?.focus();
  };

  return (
    <form
      aria-label="Cancel or no-show"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <fieldset
        aria-describedby={missing ? `${id}-error` : undefined}
        className="flex min-w-0 flex-col gap-2"
      >
        <legend className="mb-2 font-semibold">What happened?</legend>
        <div className="flex gap-2">
          {CLOSINGS.map((choice, index) => (
            <label
              key={choice.kind}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border bg-card px-3.5 font-semibold text-muted-foreground hover:text-foreground has-checked:border-role-front-desk has-checked:bg-role-front-desk-soft has-checked:text-role-front-desk has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                ref={index === 0 ? firstChoice : undefined}
                type="radio"
                name={`${id}-closing`}
                className="sr-only"
                checked={kind === choice.kind}
                onChange={() => {
                  if (locked) return;
                  setKind(choice.kind);
                  setMissing(false);
                  closing.clear();
                }}
              />
              {choice.label}
            </label>
          ))}
        </div>
        {missing && (
          <p id={`${id}-error`} className="text-sm font-medium text-destructive">
            Choose what happened
          </p>
        )}
      </fieldset>
      {kind === "cancelled" && (
        <div className="flex flex-col gap-1.5">
          <Field id={noteId} label="Note (optional)" error={noteError}>
            <Input
              id={noteId}
              autoComplete="off"
              maxLength={500}
              readOnly={locked}
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                closing.clear();
              }}
              {...invalid(noteId, noteError)}
            />
          </Field>
          <p className="text-sm text-muted-foreground">
            Kept in the activity log. The booking itself does not show it.
          </p>
        </div>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {unanswered
          ? "No answer came, so it may be closed already. Try again: nothing is done twice."
          : !noteError && refusal?.message}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onKeep}>
          Keep booking
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Closing…" : unanswered ? "Try again" : "Close booking"}
        </Button>
      </div>
    </form>
  );
}
