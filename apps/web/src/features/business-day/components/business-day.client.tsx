"use client";

import type { BusinessDay as Day } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { Sheet } from "@waldo/ui/components/sheet";
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useState, type FormEvent } from "react";
import { Field, invalid } from "@/shared/panel-form.client";
import { useBusinessDay, useOpenDay } from "../hooks/use-business-day";
import { useCloseDay } from "../hooks/use-day-close";
import { clockTime, dayName, readFloat } from "../view-models/business-day";
import { closedDayPath } from "../view-models/day-close";
import { CloseDay } from "./close-day.client";

/**
 * The business day on the cashier's screen (FEATURE-0302, task 2.5): the form
 * that opens it, or the day that is open. Nothing can be ordered before then
 * (EPIC-03/D2). Whoever may close the day does it here (FEATURE-0406).
 */
export function BusinessDay({ canClose }: { canClose: boolean }) {
  const { day, error } = useBusinessDay();
  const { open, clear, pending, refusal } = useOpenDay();
  const router = useRouter();
  // Kept when the day is closed elsewhere, to lead to its record.
  const [ending, setEnding] = useState<Day | null>(null);
  const closing = useCloseDay((closed) => {
    setEnding(null);
    router.push(closedDayPath(closed.day.id));
  });
  // Next keeps this screen when it is left.
  const { clear: clearClosing } = closing;
  useLayoutEffect(
    () => () => {
      setEnding(null);
      clearClosing();
    },
    [clearClosing],
  );

  if (error) {
    return (
      <p role="alert" className="mb-4 rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t check whether the day is open. Reload the page to try again.
      </p>
    );
  }
  if (day === undefined) {
    return <div aria-hidden="true" className="mb-4 h-24 animate-pulse rounded-lg bg-secondary" />;
  }

  return (
    <section aria-label="Business day" className="mb-4 rounded-lg border bg-card p-5">
      {day ? (
        <>
          <OpenDaySummary day={day} />
          {canClose && (
            <Button type="button" variant="outline" className="mt-4" onClick={() => setEnding(day)}>
              Close the day
            </Button>
          )}
        </>
      ) : (
        <OpenDayForm
          pending={pending}
          refused={refusal?.fields["openingFloat"]}
          onEdit={clear}
          onOpen={(openingFloat) => open({ openingFloat })}
        />
      )}
      {/* Outside the form: when another cashier was first, the day replaces it. */}
      <p role="alert" className="mt-2 text-sm font-medium text-destructive empty:hidden">
        {refusal && !refusal.fields["openingFloat"] ? refusal.message : null}
      </p>
      <Sheet
        open={ending !== null}
        title="Close the day"
        description={ending && dayName(ending.businessDate)}
        onClose={() => {
          if (closing.pending) return;
          setEnding(null);
          clearClosing();
        }}
      >
        {ending && <CloseDay day={ending} isOpen={day?.id === ending.id} closing={closing} />}
      </Sheet>
    </section>
  );
}

function OpenDaySummary({ day }: { day: Day }) {
  return (
    <output className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <span>
        <b className="block text-lg">The day is open</b>
        <span className="text-sm text-muted-foreground">
          {dayName(day.businessDate)}, opened at {clockTime(day.openedAt)} by {day.openedBy.name}
        </span>
      </span>
      <span className="text-sm text-muted-foreground">
        Opening float{" "}
        <Money
          amount={santim(day.openingFloat)}
          className="text-base font-semibold text-foreground"
        />
      </span>
    </output>
  );
}

interface OpenDayFormProps {
  pending: boolean;
  /** What the server said about the float. */
  refused: string | undefined;
  onEdit: () => void;
  onOpen: (openingFloat: number) => void;
}

function OpenDayForm({ pending, refused, onEdit, onOpen }: OpenDayFormProps) {
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const id = useId();
  const error = problem ?? refused;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const read = readFloat(typed);
    if ("problem" in read) {
      setProblem(read.problem);
      document.getElementById(id)?.focus();
    } else {
      onOpen(read.float);
    }
  };

  return (
    <form aria-label="Open the day" noValidate onSubmit={submit} className="flex flex-col gap-4">
      <header>
        <h2 className="text-lg font-bold">Open the day</h2>
        <p className="text-sm text-muted-foreground">
          Waiters and the bar can&apos;t open bills until the day is open. Count the cash in the
          drawer first.
        </p>
      </header>
      <Field id={id} label="Opening float (ETB)" error={error}>
        <div className="flex flex-wrap gap-3">
          <Input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            className="w-full max-w-60"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem(undefined);
              onEdit();
            }}
            {...invalid(id, error)}
          />
          <Button type="submit" variant="ready" aria-disabled={pending}>
            {pending ? "Opening…" : "Open the day"}
          </Button>
        </div>
      </Field>
    </form>
  );
}
