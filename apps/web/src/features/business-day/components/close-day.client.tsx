"use client";

import type { BusinessDay, OpenBillBlockingClose } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { Field, invalid } from "@/shared/panel-form.client";
import { useDayClosePreview, type useCloseDay } from "../hooks/use-day-close";
import {
  closedDayPath,
  differenceOf,
  readClose,
  type CloseField,
  type CloseProblems,
  type TypedClose,
} from "../view-models/day-close";
import { CashLine, Difference, MethodTotals } from "./day-money.client";

interface CloseDayProps {
  /** The day whose close was opened. */
  day: BusinessDay;
  /** It is still the open day. */
  isOpen: boolean;
  closing: ReturnType<typeof useCloseDay>;
}

const Alert = ({ children }: { children: string | null | undefined }) => (
  <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
    {children}
  </p>
);

/**
 * Closing the day (FEATURE-0406, task 6.4): what is still open, or the cash
 * count. What is typed stays when a bill is opened meanwhile.
 */
export function CloseDay({ day, isOpen, closing }: CloseDayProps) {
  const { pending, refusal } = closing;
  const { preview, error } = useDayClosePreview(day.id, isOpen);
  const [typed, setTyped] = useState<TypedClose>({ counted: "", note: "" });

  // While ours is being sent, its answer says what became of the day.
  if (!isOpen && !pending) {
    return (
      <>
        <Alert>{refusal?.about === "closed" ? refusal.message : null}</Alert>
        <p>This day is closed now. Its record has the cash count that was saved.</p>
        <Link
          href={closedDayPath(day.id)}
          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
        >
          See the closed day
        </Link>
      </>
    );
  }
  if (error)
    return <Alert>Couldn&apos;t load the day&apos;s totals. Close this and try again.</Alert>;
  if (!preview) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }
  if (preview.openBills.length > 0) {
    return (
      <>
        <Alert>{refusal?.about === "open_bills" ? refusal.message : null}</Alert>
        <StillOpen bills={preview.openBills} />
      </>
    );
  }
  return (
    <CountForm
      float={day.openingFloat}
      preview={preview}
      typed={typed}
      onType={setTyped}
      closing={closing}
      dayId={day.id}
    />
  );
}

function StillOpen({ bills }: { bills: readonly OpenBillBlockingClose[] }) {
  const id = useId();
  return (
    <>
      <p id={id}>
        The day can&apos;t close while a bill or tab is open. Take payment on each one first.
      </p>
      <ul aria-labelledby={id} className="divide-y rounded-lg border">
        {bills.map(({ id: billId, number, label, owner, total }) => (
          <li key={billId} className="flex items-center justify-between gap-4 p-3">
            <div className="min-w-0">
              <p className="font-bold break-words">{label}</p>
              <p className="text-sm break-words text-muted-foreground">
                Bill #{number} · {owner.name}
              </p>
            </div>
            <Money amount={santim(total)} className="font-semibold" />
          </li>
        ))}
      </ul>
    </>
  );
}

interface CountFormProps {
  dayId: string;
  float: number;
  preview: NonNullable<ReturnType<typeof useDayClosePreview>["preview"]>;
  typed: TypedClose;
  onType: (typed: TypedClose) => void;
  closing: CloseDayProps["closing"];
}

function CountForm({ dayId, float, preview, typed, onType, closing }: CountFormProps) {
  const { totals, expectedCash } = preview;
  const { close, clear, pending, refusal } = closing;
  const [problems, setProblems] = useState<CloseProblems>({});
  const id = useId();
  const difference = differenceOf(typed.counted, expectedCash);

  const errorOf = (field: CloseField) => problems[field] ?? refusal?.fields[field];
  const countedError = errorOf("countedCash");
  const noteError = errorOf("note");
  // A note was not asked for here, so the API's own expected cash is another.
  const alert = refusal?.fields["note"]
    ? "Not closed: the expected cash changed meanwhile. Check the drawer again."
    : refusal?.fields["countedCash"] || refusal?.about === "open_bills"
      ? null
      : refusal?.message;

  const edit = (change: Partial<TypedClose>) => {
    // What is being sent can't be changed.
    if (pending) return;
    onType({ ...typed, ...change });
    setProblems({});
    clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readClose(typed, expectedCash);
    if ("body" in read) {
      close({ dayId, body: read.body });
      return;
    }
    setProblems(read.problems);
    document.getElementById(`${id}-${read.problems.countedCash ? "countedCash" : "note"}`)?.focus();
  };

  return (
    <form aria-label="Cash count" noValidate onSubmit={submit} className="flex flex-col gap-4">
      <MethodTotals totals={totals} />
      <dl className="flex flex-col gap-1.5 border-t pt-3">
        <CashLine label="Opening float">
          <Money amount={santim(float)} />
        </CashLine>
        <CashLine label="Expected cash">
          <Money amount={santim(expectedCash)} className="text-lg font-bold" />
        </CashLine>
      </dl>
      <p className="text-sm text-muted-foreground">
        The float and every cash payment with its tip. Count all the cash in the drawer.
      </p>
      <Field id={`${id}-countedCash`} label="Counted cash (ETB)" error={countedError}>
        <Input
          id={`${id}-countedCash`}
          inputMode="decimal"
          autoComplete="off"
          value={typed.counted}
          onChange={(event) => edit({ counted: event.target.value })}
          {...invalid(`${id}-countedCash`, countedError)}
        />
      </Field>
      <output className="flex items-baseline justify-between gap-3 font-semibold empty:hidden">
        {difference !== null && (
          <>
            <span>Drawer</span>
            <Difference amount={difference} />
          </>
        )}
      </output>
      <Field id={`${id}-note`} label="Note" error={noteError}>
        <Input
          id={`${id}-note`}
          autoComplete="off"
          maxLength={500}
          value={typed.note}
          onChange={(event) => edit({ note: event.target.value })}
          {...invalid(`${id}-note`, noteError)}
        />
        <p className="text-sm text-muted-foreground">Needed when the drawer is short or over.</p>
      </Field>
      <p className="rounded-md bg-secondary p-3 text-sm font-medium">
        Closing can&apos;t be undone: a closed day is never opened again, and its count and note
        can&apos;t be changed.
      </p>
      <Button type="submit" size="lg" aria-disabled={pending}>
        {pending ? "Closing…" : "Close the day for good"}
      </Button>
      <Alert>{alert}</Alert>
    </form>
  );
}
