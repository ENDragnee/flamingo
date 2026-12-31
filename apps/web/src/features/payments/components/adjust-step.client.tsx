"use client";

import type { ApplyAdjustment, BillPayment } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Choice, FormAlert } from "@/shared/form-parts.client";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import { useBillLines } from "../hooks/use-payment";
import {
  DISCOUNT_UNITS,
  lineOption,
  OTHER_REASON,
  readAdjustment,
  REASONS,
  type AdjustmentChoice,
  type AdjustmentField,
  type AdjustmentProblems,
  type TypedAdjustment,
} from "../view-models/adjustments";
import { isSplit } from "../view-models/split";

interface AdjustStepProps {
  choice: AdjustmentChoice;
  payment: BillPayment;
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onBack: () => void;
  onApply: (body: ApplyAdjustment) => void;
}

/** In the order they are on the screen. */
const FIELDS: readonly AdjustmentField[] = ["amount", "lineId", "reason", "otherReason"];

/**
 * A discount on the bill or one line, or a free item, with its reason
 * (FEATURE-0404, task 4.5; EPIC-04/D5). It takes the payment form's place, as
 * the split step does. The API says whether it is applied or waits for admin.
 */
export function AdjustStep({
  choice,
  payment,
  pending,
  refusal,
  onEdit,
  onBack,
  onApply,
}: AdjustStepProps) {
  const [typed, setTyped] = useState<TypedAdjustment>({
    unit: "percent",
    amount: "",
    lineId: "",
    reason: "",
    otherReason: "",
  });
  const [problems, setProblems] = useState<AdjustmentProblems>({});
  const { lines, error } = useBillLines(payment.bill.id, true);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const isComp = choice === "comp";
  const isOther = typed.reason === OTHER_REASON;
  // The button that opened the step is gone.
  useLayoutEffect(() => heading.current?.focus(), []);

  const edit = (change: Partial<TypedAdjustment>) => {
    // What is being sent can't be changed.
    if (pending) return;
    setTyped((before) => ({ ...before, ...change }));
    setProblems({});
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readAdjustment(choice, typed);
    if ("body" in read) {
      onApply(read.body);
      return;
    }
    setProblems(read.problems);
    const first = FIELDS.find((field) => read.problems[field]);
    if (first) document.getElementById(`${id}-${first}`)?.focus();
  };

  // The API's names for the fields.
  const refused: AdjustmentProblems = {
    amount: refusal?.fields["percent"] ?? refusal?.fields["amount"],
    lineId: refusal?.fields["roundItemId"],
    [isOther ? "otherReason" : "reason"]: refusal?.fields["reason"],
  };
  const errorOf = (field: AdjustmentField) => problems[field] ?? refused[field];
  const saidByField = FIELDS.some((field) => refused[field]);

  /** What a field's control and its error share. */
  const control = (field: AdjustmentField) => {
    const inputId = `${id}-${field}`;
    return { id: inputId, value: typed[field], ...invalid(inputId, errorOf(field)) };
  };
  const field = (name: AdjustmentField) => ({ id: `${id}-${name}`, error: errorOf(name) });

  return (
    <form
      aria-labelledby={`${id}-title`}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <h3
        ref={heading}
        id={`${id}-title`}
        tabIndex={-1}
        className="border-t pt-3 text-lg font-bold outline-none"
      >
        {isComp ? "Free item" : "Discount"}
      </h3>
      {isSplit(payment) && (
        <p className="rounded-md bg-waiting-soft px-3.5 py-3 font-semibold text-waiting">
          This bill is split into {payment.parts.length} parts.{" "}
          {isComp ? "A free item" : "A discount"} makes it one part again, so split it afterwards.
        </p>
      )}
      {!isComp && (
        <>
          <Choice
            legend="Discount in"
            name={`${id}-unit`}
            options={DISCOUNT_UNITS}
            chosen={typed.unit}
            onChoose={(unit) => edit({ unit })}
          />
          <Field
            {...field("amount")}
            label={typed.unit === "percent" ? "Percent off" : "Amount off (ETB)"}
          >
            <Input
              {...control("amount")}
              autoComplete="off"
              inputMode="decimal"
              maxLength={20}
              onChange={({ target: { value } }) => edit({ amount: value })}
            />
          </Field>
        </>
      )}
      <Field {...field("lineId")} label={isComp ? "Item" : "On"}>
        <select
          {...control("lineId")}
          className={SELECT_CLASSES}
          onChange={({ target: { value } }) => edit({ lineId: value })}
        >
          <option value="" disabled={isComp}>
            {isComp ? "Choose the item" : "The whole bill"}
          </option>
          {lines?.map((line) => {
            const { id: lineId, taken, label } = lineOption(line, payment);
            return (
              <option key={lineId} value={lineId} disabled={taken}>
                {label}
              </option>
            );
          })}
        </select>
        {isComp && (
          <p className="text-sm text-muted-foreground">
            It stays on the bill at no charge, all of the line.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            Couldn&apos;t load the items on this bill. Close this and try again.
          </p>
        )}
      </Field>
      <Field {...field("reason")} label="Reason">
        <select
          {...control("reason")}
          className={SELECT_CLASSES}
          onChange={({ target: { value } }) => edit({ reason: value })}
        >
          <option value="" disabled>
            Choose a reason
          </option>
          {REASONS[choice].map((reason) => (
            <option key={reason}>{reason}</option>
          ))}
          <option value={OTHER_REASON}>Other</option>
        </select>
      </Field>
      {isOther && (
        <Field {...field("otherReason")} label="Which reason?">
          <Input
            {...control("otherReason")}
            autoComplete="off"
            maxLength={200}
            onChange={({ target: { value } }) => edit({ otherReason: value })}
          />
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-disabled={pending}
          onClick={() => {
            if (!pending) onBack();
          }}
        >
          Back
        </Button>
        {/* Not `disabled`, which would drop the keyboard's focus. */}
        <Button type="submit" size="lg" className="flex-1" aria-disabled={pending}>
          {pending ? "Applying…" : isComp ? "Make it free" : "Apply discount"}
        </Button>
      </div>
      <FormAlert>{!saidByField && refusal?.message}</FormAlert>
    </form>
  );
}
