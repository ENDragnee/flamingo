"use client";

import type { BookingRequest } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { Choice, FormAlert } from "@/shared/form-parts.client";
import { Field, invalid } from "@/shared/panel-form.client";
import type { Deciding } from "../hooks/use-deciding";
import { declineReasons, NO_ANSWER, readReason, type DeclineChoice } from "../view-models/deciding";

interface DeclineFormProps {
  request: BookingRequest;
  deciding: Deciding;
  onClose: () => void;
}

/** Why a request is declined: one of the usual reasons, or another in words (EPIC-08/D13). */
export function DeclineForm({ request, deciding, onClose }: DeclineFormProps) {
  const { pending, refusal, unanswered } = deciding;
  const [choice, setChoice] = useState<DeclineChoice | null>(null);
  const [text, setText] = useState("");
  const [missing, setMissing] = useState<{ message: string } | null>(null);
  const form = useFocusProblem(missing ?? refusal);
  const id = useId();
  const problem = missing?.message ?? refusal?.fields["reason"];
  const inWords = choice === "other";

  const edited = () => {
    setMissing(null);
    deciding.clear();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const { reason, problem: wrong } = readReason(choice, text);
    if (wrong !== undefined) {
      setMissing({ message: wrong });
      return;
    }
    setMissing(null);
    deciding.send({ to: "decline", body: { version: request.version, reason } });
  };

  return (
    <form
      ref={form}
      aria-label="Decline"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <Choice
        legend="Why?"
        name={`${id}-why`}
        options={declineReasons(request.kind)}
        chosen={choice}
        onChoose={(next) => {
          if (pending) return;
          setChoice(next);
          edited();
        }}
        error={inWords ? undefined : problem}
      />
      {inWords && (
        <Field id={`${id}-reason`} label="Reason" error={problem}>
          <Input
            id={`${id}-reason`}
            autoComplete="off"
            readOnly={pending}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              edited();
            }}
            {...invalid(`${id}-reason`, problem)}
          />
        </Field>
      )}
      <p className="text-sm text-muted-foreground">
        The reason is for staff. The guest is not told, so call them on {request.phone}.
      </p>
      <FormAlert>{unanswered ? NO_ANSWER : !problem && refusal?.message}</FormAlert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          Keep request
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Declining…" : unanswered ? "Try again" : "Decline request"}
        </Button>
      </div>
    </form>
  );
}
