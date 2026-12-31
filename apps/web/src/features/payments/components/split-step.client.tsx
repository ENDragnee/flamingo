"use client";

import type { BillPayment, SplitBill } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Choice, FormAlert } from "@/shared/form-parts.client";
import type { Refusal } from "@/shared/api-refusal";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import { useBillLines } from "../hooks/use-payment";
import {
  assignmentOf,
  COUNT_PROBLEM,
  countedNames,
  FEWEST_PARTS,
  isSplit,
  partOfUnit,
  readByItem,
  readCount,
  SPLIT_MODES,
  unassignedOf,
  unitsOf,
  type Assignment,
  type SplitChoice,
} from "../view-models/split";

interface SplitStepProps {
  payment: BillPayment;
  pending: boolean;
  refusal: Refusal | null;
  onEdit: () => void;
  onBack: () => void;
  onSplit: (body: SplitBill) => void;
}

/**
 * How the bill is split (FEATURE-0403, task 3.4; EPIC-04/D3): evenly, or by
 * choosing a part for every item. It takes the payment form's place, so
 * nothing is paid while an item is in no part.
 */
export function SplitStep({ payment, pending, refusal, onEdit, onBack, onSplit }: SplitStepProps) {
  const { bill, parts, discountTotal } = payment;
  const [mode, setMode] = useState<SplitChoice>(parts[0]?.mode === "by_item" ? "by_item" : "even");
  const [typed, setTyped] = useState(() => String(isSplit(payment) ? parts.length : FEWEST_PARTS));
  // The last number of parts that made sense: while another is typed, the items keep theirs.
  const [count, setCount] = useState(() => readCount(typed) ?? FEWEST_PARTS);
  // What was chosen here, over how the bill is split now.
  const [changed, setChanged] = useState<Assignment>({});
  const [problem, setProblem] = useState<{ field: "count" | "items"; text: string } | null>(null);
  const byItem = mode === "by_item";
  const { lines, error } = useBillLines(bill.id, byItem);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  // The button that opened the step is gone.
  useLayoutEffect(() => heading.current?.focus(), []);

  const units = unitsOf(lines ?? []);
  const assignment = { ...assignmentOf(units, parts), ...changed };
  const unassigned = unassignedOf(units, assignment, count);
  const countId = `${id}-count`;
  const countError = problem?.field === "count" ? problem.text : undefined;

  const edit = (change: () => void) => {
    // What is being sent can't be changed.
    if (pending) return;
    change();
    setProblem(null);
    onEdit();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || (byItem && !lines)) return;
    const wanted = readCount(typed);
    if (wanted === null) {
      setProblem({ field: "count", text: COUNT_PROBLEM });
      document.getElementById(countId)?.focus();
      return;
    }
    if (!byItem) {
      onSplit({ mode: "even", parts: wanted });
      return;
    }
    const read = readByItem(units, assignment, wanted);
    if ("body" in read) {
      onSplit(read.body);
      return;
    }
    setProblem({ field: "items", text: read.problem });
    if (unassigned[0]) document.getElementById(`${id}-${unassigned[0].key}`)?.focus();
  };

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
        Split the bill
      </h3>
      <Choice
        legend="How is it split?"
        name={`${id}-mode`}
        options={SPLIT_MODES}
        chosen={mode}
        onChoose={(next) => edit(() => setMode(next))}
      />
      <Field id={countId} label="Number of parts" error={countError}>
        <Input
          id={countId}
          autoComplete="off"
          inputMode="numeric"
          maxLength={2}
          value={typed}
          onChange={({ target: { value } }) =>
            edit(() => {
              setTyped(value);
              setCount((before) => readCount(value) ?? before);
            })
          }
          {...invalid(countId, countError)}
        />
      </Field>
      {byItem &&
        (error ? (
          <p role="alert" className="font-medium text-destructive">
            Couldn&apos;t load the items on this bill. Close this and try again.
          </p>
        ) : !lines ? (
          <div aria-hidden="true" className="h-32 animate-pulse rounded-lg bg-secondary" />
        ) : (
          <>
            <fieldset className="min-w-0">
              <legend className="font-semibold">Who had what?</legend>
              {discountTotal > 0 && (
                <p className="text-sm text-muted-foreground">
                  Discounts on the whole bill are shared in proportion.
                </p>
              )}
              <ul className="divide-y">
                {units.map((unit) => {
                  const unitId = `${id}-${unit.key}`;
                  const part = partOfUnit(assignment, unit, count);
                  return (
                    <li key={unit.key} className="flex items-center justify-between gap-3 py-1.5">
                      <div className="min-w-0">
                        <label htmlFor={unitId} className="break-words">
                          {unit.label}
                        </label>
                        <p className="text-sm break-words text-muted-foreground">
                          <Money amount={santim(unit.unitPrice)} />
                          {unit.note && ` · ${unit.note}`}
                        </p>
                      </div>
                      <select
                        id={unitId}
                        className={cn(SELECT_CLASSES, "w-28 shrink-0")}
                        value={part ?? ""}
                        aria-invalid={(problem?.field === "items" && part === null) || undefined}
                        onChange={({ target: { value } }) =>
                          edit(() =>
                            setChanged((before) => ({ ...before, [unit.key]: Number(value) })),
                          )
                        }
                      >
                        <option value="" disabled>
                          No part
                        </option>
                        {Array.from({ length: count }, (_, i) => (
                          <option key={i} value={i + 1}>
                            Part {i + 1}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
            <output className="rounded-md bg-muted px-3.5 py-3">
              {unassigned.length > 0 ? (
                <>
                  <b className="block break-words">
                    Not in a part yet:{" "}
                    {countedNames(unassigned.map(({ name }) => ({ name, quantity: 1 })))}
                  </b>
                  Payment is blocked until every item is in a part.
                </>
              ) : (
                "Every item is in a part."
              )}
            </output>
          </>
        ))}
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
          {pending ? "Splitting…" : byItem ? "Split by item" : "Split evenly"}
        </Button>
      </div>
      <FormAlert>{(problem?.field === "items" && problem.text) || refusal?.message}</FormAlert>
    </form>
  );
}
