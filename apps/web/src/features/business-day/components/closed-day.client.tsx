"use client";

import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import { isUnanswered } from "@/shared/api-refusal";
import { useClosedDay } from "../hooks/use-day-close";
import { closedDayRefusalText, fullDayName, momentText } from "../view-models/day-close";
import { CashLine, Difference, MethodTotals } from "./day-money.client";

/** A closed day's record, read-only (spec "View a closed day"). Every amount is the API's. */
export function ClosedDay({ dayId }: { dayId: string }) {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Link
        href="/cashier"
        className="inline-flex min-h-11 items-center self-start font-semibold underline-offset-4 hover:underline"
      >
        Back to the cashier&apos;s screen
      </Link>
      <Record dayId={dayId} />
    </div>
  );
}

function Record({ dayId }: { dayId: string }) {
  const { closed, error } = useClosedDay(dayId);
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        {isUnanswered(error)
          ? "Couldn't load the closed day. Reload the page to try again."
          : closedDayRefusalText(error)}
      </p>
    );
  }
  if (!closed) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const { day, closedAt, closedBy, totals, expectedCash, countedCash, cashDifference, note } =
    closed;
  return (
    <section
      aria-label="Closed day"
      className="flex flex-col gap-5 rounded-lg border bg-card p-5 text-foreground"
    >
      <header>
        <h2 className="text-lg font-bold">{fullDayName(day.businessDate)}</h2>
        <p className="text-sm text-muted-foreground">
          Day {day.number}. Opened {momentText(day.openedAt)} by {day.openedBy.name}
        </p>
        <p className="text-sm text-muted-foreground">
          Closed {momentText(closedAt)} by {closedBy.name}
        </p>
      </header>
      <MethodTotals totals={totals} />
      <dl className="flex flex-col gap-1.5 border-t pt-3">
        <CashLine label="Opening float">
          <Money amount={santim(day.openingFloat)} />
        </CashLine>
        <CashLine label="Expected cash">
          <Money amount={santim(expectedCash)} />
        </CashLine>
        <CashLine label="Counted cash">
          <Money amount={santim(countedCash)} />
        </CashLine>
        <CashLine label="Drawer">
          <Difference amount={cashDifference} />
        </CashLine>
      </dl>
      <div className="border-t pt-3">
        <h3 className="font-semibold">Note</h3>
        <p className="break-words whitespace-pre-wrap">{note ?? "No note."}</p>
      </div>
    </section>
  );
}
