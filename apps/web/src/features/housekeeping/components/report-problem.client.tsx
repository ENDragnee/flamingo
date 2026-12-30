"use client";

import type { HousekeepingRoom } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useState, type FormEvent, type RefObject } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";
import { useRoomChange } from "../hooks/use-housekeeping";
import {
  NOTE_MAX,
  PROBLEM_KINDS,
  readReport,
  reportBlockedText,
  reportRefusalOf,
  type ProblemKind,
  type ReportProblems,
} from "../view-models/report";
import type { RoomStep } from "../view-models/rooms";

interface ReportProblemProps {
  /** The room it was opened for, as it was then; `null` while closed. */
  room: HousekeepingRoom | null;
  /** The same room on the board now, `undefined` once it has left it. */
  current: HousekeepingRoom | undefined;
  finalFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onReported: (room: HousekeepingRoom) => void;
}

/**
 * Takes a room out of order (EPIC-06/D20). It lives beside the groups, not in
 * a card, so what was typed stays when the room moves to another group. The
 * report goes with the version on the board now, since a colleague starting
 * to clean the room doesn't fix the shower.
 */
export function ReportProblem({
  room,
  current,
  finalFocus,
  onClose,
  onReported,
}: ReportProblemProps) {
  const { change, clear, pending, error } = useRoomChange({
    onDone: (done) => onReported(done.room),
  });
  const blocked = room && !pending ? reportBlockedText(room.number, current) : null;
  const close = () => {
    // Whether it went through is about to be known.
    if (pending) return;
    clear();
    onClose();
  };
  return (
    <Sheet
      open={room !== null}
      title={`Report a problem, room ${room?.number}`}
      description="The room is taken out of order until someone puts it back in service."
      finalFocus={finalFocus}
      onClose={close}
    >
      {blocked ? (
        <p role="alert" className="font-medium text-destructive">
          {blocked}
        </p>
      ) : (
        <ReportForm
          pending={pending}
          refusal={error && room ? reportRefusalOf(error, room.number) : null}
          onEdit={clear}
          onCancel={close}
          onSend={(step) => {
            if (current) change({ room: current, step });
          }}
        />
      )}
    </Sheet>
  );
}

interface ReportFormProps {
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onCancel: () => void;
  onSend: (step: RoomStep) => void;
}

function ReportForm({ pending, refusal, onEdit, onCancel, onSend }: ReportFormProps) {
  const [kind, setKind] = useState<ProblemKind | null>(null);
  const [details, setDetails] = useState("");
  const [problems, setProblems] = useState<ReportProblems>({});
  const id = useId();
  const detailsId = `${id}-details`;
  const refusedNote = refusal?.fields["note"];
  const detailsError = problems.details ?? refusedNote;

  const edited = () => {
    setProblems({});
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readReport(kind, details);
    if (read.step) {
      onSend(read.step);
      return;
    }
    setProblems(read.problems);
    const first = read.problems.kind ? `${id}-${PROBLEM_KINDS[0].kind}` : detailsId;
    document.getElementById(first)?.focus();
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <fieldset
        aria-describedby={problems.kind ? `${id}-error` : undefined}
        className="flex min-w-0 flex-col gap-2"
      >
        <legend className="mb-2 font-semibold">What is wrong?</legend>
        <div className="flex flex-wrap gap-2">
          {PROBLEM_KINDS.map((option) => (
            <label
              key={option.kind}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md border bg-card px-3.5 font-semibold text-muted-foreground hover:text-foreground has-checked:border-role-housekeeping has-checked:bg-role-housekeeping-soft has-checked:text-role-housekeeping has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input
                id={`${id}-${option.kind}`}
                type="radio"
                name={`${id}-kind`}
                className="sr-only"
                checked={kind === option.kind}
                onChange={() => {
                  // What is being sent stays as it was.
                  if (pending) return;
                  setKind(option.kind);
                  edited();
                }}
              />
              {option.label}
            </label>
          ))}
        </div>
        {problems.kind && (
          <p id={`${id}-error`} className="text-sm font-medium text-destructive">
            {problems.kind}
          </p>
        )}
      </fieldset>
      <Field id={detailsId} label="Details" error={detailsError}>
        <Input
          id={detailsId}
          autoComplete="off"
          placeholder="e.g. shower is leaking"
          maxLength={NOTE_MAX}
          value={details}
          onChange={(event) => {
            if (pending) return;
            setDetails(event.target.value);
            edited();
          }}
          {...invalid(detailsId, detailsError)}
        />
      </Field>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusedNote ? null : refusal?.message}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="destructive" className="flex-1" aria-disabled={pending}>
          {pending ? "Saving…" : "Mark out of order"}
        </Button>
      </div>
    </form>
  );
}
