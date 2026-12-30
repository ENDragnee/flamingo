"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useRef, useState, type FormEvent } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";
import { CLOSINGS, readClosing, type Closing, type Ending } from "../view-models/closing";

interface CloseFormProps {
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onClose: (ending: Ending) => void;
  onKeep: () => void;
}

/** How a booking ended: cancelled, with a note if there is something to say, or a no-show. */
export function CloseForm({ pending, refusal, onEdit, onClose, onKeep }: CloseFormProps) {
  const [closing, setClosing] = useState<Closing | null>(null);
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState(false);
  const firstChoice = useRef<HTMLInputElement>(null);
  const id = useId();
  const noteId = `${id}-note`;
  const noteError = closing === "cancelled" ? refusal?.fields["note"] : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const ending = readClosing(closing, note);
    if (ending) {
      onClose(ending);
      return;
    }
    setMissing(true);
    firstChoice.current?.focus();
  };

  return (
    <form
      aria-label="Close the reservation"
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
          {CLOSINGS.map(({ kind, label }, index) => (
            <label
              key={kind}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border bg-card px-3.5 font-semibold text-muted-foreground hover:text-foreground has-checked:border-role-front-desk has-checked:bg-role-front-desk-soft has-checked:text-role-front-desk has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                ref={index === 0 ? firstChoice : undefined}
                type="radio"
                name={`${id}-closing`}
                className="sr-only"
                checked={closing === kind}
                onChange={() => {
                  // What is being sent can't be changed.
                  if (pending) return;
                  setClosing(kind);
                  setMissing(false);
                  onEdit();
                }}
              />
              {label}
            </label>
          ))}
        </div>
        {missing && (
          <p id={`${id}-error`} className="text-sm font-medium text-destructive">
            Choose what happened
          </p>
        )}
      </fieldset>
      {closing === "cancelled" && (
        <Field id={noteId} label="Note (optional)" error={noteError}>
          <Input
            id={noteId}
            autoComplete="off"
            maxLength={500}
            readOnly={pending}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              onEdit();
            }}
            {...invalid(noteId, noteError)}
          />
        </Field>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal && !noteError ? refusal.message : null}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) onKeep();
          }}
        >
          Keep it
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Closing…" : "Close reservation"}
        </Button>
      </div>
    </form>
  );
}
