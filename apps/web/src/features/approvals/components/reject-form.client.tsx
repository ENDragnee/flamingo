"use client";

import type { RejectRound } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Field, invalid } from "@/shared/panel-form.client";
import { REJECT_REASONS, type RejectReason } from "@/shared/reject-reasons";
import { readRejection, type RejectionProblems } from "../view-models/approvals";

interface RejectFormProps {
  pending: boolean;
  /** What the server said about the note. */
  refusedNote: string | undefined;
  onEdit: () => void;
  onReject: (body: RejectRound) => void;
  onCancel: () => void;
}

/** Why the round goes back: one of four reasons, and a note for "Other". */
export function RejectForm({ pending, refusedNote, onEdit, onReject, onCancel }: RejectFormProps) {
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [note, setNote] = useState("");
  const [problems, setProblems] = useState<RejectionProblems>({});
  const firstReason = useRef<HTMLInputElement>(null);
  const id = useId();
  const noteId = `${id}-note`;
  const noteError = problems.note ?? refusedNote;

  // The button that opened the form is gone, so focus moves into it.
  useEffect(() => firstReason.current?.focus(), []);

  const edited = () => {
    setProblems({});
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readRejection(reason, note);
    if ("body" in read) {
      onReject(read.body);
      return;
    }
    setProblems(read.problems);
    if (read.problems.note) document.getElementById(noteId)?.focus();
    else firstReason.current?.focus();
  };

  return (
    <form
      aria-label="Reject the round"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-3 border-t pt-3"
    >
      <fieldset
        aria-describedby={problems.reason ? `${id}-error` : undefined}
        className="flex min-w-0 flex-col gap-2"
      >
        <legend className="mb-2 font-semibold">Why is it going back?</legend>
        <div className="flex flex-wrap gap-2">
          {REJECT_REASONS.map((option, index) => (
            <label
              key={option.reason}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md border bg-card px-3.5 font-semibold text-muted-foreground hover:text-foreground has-checked:border-role-cashier has-checked:bg-role-cashier-soft has-checked:text-role-cashier has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                ref={index === 0 ? firstReason : undefined}
                type="radio"
                name={`${id}-reason`}
                className="sr-only"
                checked={reason === option.reason}
                onChange={() => {
                  setReason(option.reason);
                  edited();
                }}
              />
              {option.label}
            </label>
          ))}
        </div>
        {problems.reason && (
          <p id={`${id}-error`} className="text-sm font-medium text-destructive">
            {problems.reason}
          </p>
        )}
      </fieldset>
      {reason === "other" && (
        <Field id={noteId} label="Note" error={noteError}>
          <Input
            id={noteId}
            autoComplete="off"
            maxLength={200}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              edited();
            }}
            {...invalid(noteId, noteError)}
          />
        </Field>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) onCancel();
          }}
        >
          Cancel
        </Button>
        <Button type="submit" variant="destructive" className="flex-1" aria-disabled={pending}>
          {pending ? "Rejecting…" : "Reject round"}
        </Button>
      </div>
    </form>
  );
}
