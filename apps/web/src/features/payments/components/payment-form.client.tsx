"use client";

import type { BillPart } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid } from "@/shared/panel-form.client";
import {
  ENTRIES,
  MANUAL_METHODS,
  METHOD_LABEL,
  readPayment,
  readTip,
  type PaymentField,
  type PaymentProblems,
  type SentPayment,
  type TypedPayment,
} from "../view-models/payments";

interface PaymentFormProps {
  part: BillPart;
  /** The bill's owner, who gets the tip whoever takes the payment. */
  owner: string;
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onPay: (payment: SentPayment) => void;
}

const FIELDS: readonly PaymentField[] = ["reference", "reason", "tip"];

/** How one part is paid: cash, card with its POS reference, or by hand, with an optional tip. */
export function PaymentForm({ part, owner, pending, refusal, onEdit, onPay }: PaymentFormProps) {
  const [typed, setTyped] = useState<TypedPayment>({
    entry: "counter",
    method: "telebirr",
    tip: "",
    reference: "",
    reason: "",
  });
  const [problems, setProblems] = useState<PaymentProblems>({});
  // Only the API knows that a provider is set for Card; once it says so, the
  // reason stays asked for.
  const [cardReason, setCardReason] = useState(false);
  if (typed.entry === "pos" && refusal?.fields["reason"] && !cardReason) setCardReason(true);
  const id = useId();
  const { entry } = typed;
  const { id: partId, amountDue } = part;
  const tip = readTip(typed.tip) ?? 0;

  const edit = (change: Partial<TypedPayment>) => {
    // What is being sent can't be changed.
    if (pending) return;
    setTyped((before) => ({ ...before, ...change }));
    setProblems({});
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readPayment(typed, cardReason);
    if ("body" in read) {
      onPay({ partId, amountDue, body: read.body });
      return;
    }
    setProblems(read.problems);
    const first = FIELDS.find((field) => read.problems[field]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  const input = (field: PaymentField, label: string, maxLength: number, hint?: string) => {
    const error = problems[field] ?? refusal?.fields[field];
    const inputId = `${id}-${field}`;
    return (
      <Field id={inputId} label={label} error={error}>
        <Input
          id={inputId}
          autoComplete="off"
          inputMode={field === "tip" ? "decimal" : undefined}
          maxLength={maxLength}
          value={typed[field]}
          onChange={(event) => edit({ [field]: event.target.value })}
          {...invalid(inputId, error)}
        />
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </Field>
    );
  };

  // Said by the fields they name; anything else is said under the form.
  const shown = FIELDS.filter(
    (field) =>
      field === "tip" ||
      (field === "reference" && entry !== "counter") ||
      (field === "reason" && (entry === "manual" || (entry === "pos" && cardReason))),
  );
  const message = refusal && !shown.some((field) => refusal.fields[field]) ? refusal.message : null;

  if (amountDue === 0) {
    return (
      <form
        aria-label="Payment"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending) {
            onPay({ partId, amountDue, body: { entry: "counter", method: "cash" } });
          }
        }}
      >
        <p>There is nothing to pay.</p>
        <Button type="submit" variant="ready" size="lg" aria-disabled={pending}>
          {pending ? "Closing…" : "Close the bill"}
        </Button>
        <FormAlert>{refusal?.message}</FormAlert>
      </form>
    );
  }

  return (
    <form aria-label="Payment" noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Choice
        legend="How does the guest pay?"
        name={`${id}-entry`}
        options={ENTRIES.map((one) => ({ value: one.entry, label: one.label }))}
        chosen={entry}
        onChoose={(next) => edit({ entry: next })}
      />
      {entry === "manual" && (
        <>
          <p className="text-sm text-muted-foreground">
            For when the provider or the POS is down. Admin reviews every payment entered by hand.
          </p>
          <Choice
            legend="Method"
            name={`${id}-method`}
            options={MANUAL_METHODS.map((method) => ({
              value: method,
              label: METHOD_LABEL[method],
            }))}
            chosen={typed.method}
            onChoose={(method) => edit({ method })}
          />
        </>
      )}
      {shown.includes("reference") &&
        input("reference", entry === "pos" ? "POS approval reference" : "Reference", 100)}
      {shown.includes("reason") &&
        input("reason", entry === "pos" ? "Why is it typed in?" : "Why by hand?", 200)}
      {input("tip", "Tip (ETB), optional", 20, `Goes to ${owner}.`)}
      <p className="flex items-baseline justify-between gap-3 border-t pt-3 font-semibold">
        <span>To take from the guest</span>
        <Money amount={santim(amountDue + tip)} className="text-xl font-bold" />
      </p>
      <Button
        type="submit"
        variant="ready"
        size="lg"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
      >
        {pending ? "Recording…" : "Record payment"}
      </Button>
      <FormAlert>{message}</FormAlert>
    </form>
  );
}

const FormAlert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
    {children}
  </p>
);

interface ChoiceProps<Value extends string> {
  legend: string;
  name: string;
  options: readonly { value: Value; label: string }[];
  chosen: Value;
  onChoose: (value: Value) => void;
}

/** One of a few, each a button's size. */
function Choice<Value extends string>({
  legend,
  name,
  options,
  chosen,
  onChoose,
}: ChoiceProps<Value>) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(({ value, label }) => (
          <label
            key={value}
            className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-md border bg-card px-3 font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={chosen === value}
              onChange={() => onChoose(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
