"use client";

import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";

interface OpenTabFormProps {
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onOpen: (tabName: string) => void;
  onCancel: () => void;
}

/** "Open a tab": a bill under the guest's name, with no table. */
export function OpenTabForm({ pending, refusal, onEdit, onOpen, onCancel }: OpenTabFormProps) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const error = problem ?? refusal?.fields["tabName"];
  useEffect(() => input.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const tabName = typed.trim();
    if (tabName) return onOpen(tabName);
    setProblem("Enter the guest's name");
    input.current?.focus();
  };

  return (
    <form
      aria-label="Open a tab"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
    >
      <Field id={id} label="Guest's name" error={error}>
        <Input
          ref={input}
          id={id}
          autoComplete="off"
          maxLength={60}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setProblem(undefined);
            onEdit();
          }}
          {...invalid(id, error)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Opening…" : "Open tab"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal && !refusal.fields["tabName"] ? refusal.message : null}
      </p>
    </form>
  );
}
