"use client";

import type { SeatableTable } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { useId, useState, type FormEvent } from "react";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { FormAlert, useFocusWhenLost } from "@/shared/form-parts.client";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { Seater, SeatingBooking } from "@/shared/seat-reservation";
import { useServingWaiters } from "../hooks/use-seating";
import {
  needsWaiter,
  pickText,
  seatsText,
  waiterText,
  type SeatingProblem,
} from "../view-models/seating";

/** What a step begins with. The button that led to it is gone, and with it the focus. */
function Lead({ children }: { children: string }) {
  const lead = useFocusWhenLost<HTMLParagraphElement>();
  return (
    <p ref={lead} tabIndex={-1} className="break-words outline-none">
      {children}
    </p>
  );
}

interface FreeTablesProps {
  booking: SeatingBooking;
  tables: readonly SeatableTable[];
  seater: Seater;
  /** The table being seated at. */
  seatingAt: string | null;
  /** Why the last one was refused. */
  problem: string | null;
  onPick: (table: SeatableTable) => void;
}

/** The free tables in the server's order; a tap seats the guests there. */
export function FreeTables({
  booking,
  tables,
  seater,
  seatingAt,
  problem,
  onPick,
}: FreeTablesProps) {
  return (
    <div className="flex flex-col gap-3">
      <FormAlert>{problem}</FormAlert>
      <Lead>{pickText(booking, tables)}</Lead>
      {tables.length > 0 && (
        <ul aria-label="Free tables" className="flex flex-col gap-2">
          {tables.map((table) => (
            <li key={table.id}>
              <button
                type="button"
                aria-disabled={seatingAt !== null}
                onClick={() => onPick(table)}
                className="flex min-h-14 w-full items-center gap-3 rounded-md border bg-card px-3.5 py-2 text-left outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0 flex-1 break-words">
                  <b>{table.label}</b>{" "}
                  <span className="text-sm text-muted-foreground">{table.section.name}</span>{" "}
                  <span className="block text-sm">{seatsText(table, booking.partySize)}</span>{" "}
                  <span className="block text-sm text-muted-foreground">
                    {waiterText(table, seater)}
                  </span>
                </span>{" "}
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {seatingAt === table.id && <Badge tone="preparing">Seating…</Badge>}
                  {table.booked && <Badge tone="brand">Booked table</Badge>}{" "}
                  {needsWaiter(table, seater) && (
                    <Badge tone="waiting">
                      {seater.unassigned === "nobody" ? "Needs a waiter" : "Choose a waiter"}
                    </Badge>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface WhoServesProps {
  label: string;
  pending: boolean;
  problem: SeatingProblem | null;
  /** The choice changed, so the last refusal is old. */
  onEdit: () => void;
  onSeat: (waiterId: string) => void;
  onBack: () => void;
}

/** "Who is serving this table?", for a table that has no waiter: they get its bill. */
export function WhoServes({ label, pending, problem, onEdit, onSeat, onBack }: WhoServesProps) {
  const { waiters, failed, readAgain } = useServingWaiters();
  const [waiterId, setWaiterId] = useState("");
  const [missing, setMissing] = useState<object | null>(null);
  const form = useFocusProblem(missing);
  const id = useId();
  // One deactivated meanwhile is no longer chosen.
  const chosen = waiters?.find((waiter) => waiter.id === waiterId);
  const wrong = missing && !chosen ? "Choose a waiter" : problem?.waiter;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (chosen) onSeat(chosen.id);
    else setMissing({});
  };

  return (
    <form
      ref={form}
      aria-label={`Seat at ${label}`}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <Lead>{`${label} has no waiter. Whoever you choose gets the bill.`}</Lead>
      {failed ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            Couldn&apos;t load the waiters.
          </p>
          <Button type="button" variant="outline" onClick={readAgain}>
            Try again
          </Button>
        </div>
      ) : !waiters ? (
        <div aria-hidden="true" className="h-11 animate-pulse rounded-md bg-secondary" />
      ) : waiters.length === 0 ? (
        <p className="text-muted-foreground">There are no active waiters.</p>
      ) : (
        <Field id={id} label="Who is serving this table?" error={wrong}>
          <select
            id={id}
            className={SELECT_CLASSES}
            value={chosen ? waiterId : ""}
            onChange={(event) => {
              // What is being sent can't be changed.
              if (pending) return;
              setWaiterId(event.target.value);
              setMissing(null);
              onEdit();
            }}
            {...invalid(id, wrong)}
          >
            <option value="">Choose a waiter</option>
            {waiters.map((waiter) => (
              <option key={waiter.id} value={waiter.id}>
                {waiter.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <FormAlert>{problem && !problem.waiter ? problem.message : null}</FormAlert>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onBack}>
          Another table
        </Button>
        {waiters && waiters.length > 0 && (
          <Button type="submit" className="flex-1" aria-disabled={pending}>
            {pending ? "Seating…" : `Seat at ${label}`}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * For front desk, who can't read who the waiters are yet, so a table that has
 * none can't be seated by them. `WhoServes` takes its place once they can.
 */
export function NoWaiter({
  label,
  onCheck,
  onBack,
}: {
  label: string;
  onCheck: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Lead>
        {`${label} has no waiter, and its bill needs one. Choose another table, or ask an admin to give ${label} a waiter.`}
      </Lead>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onCheck}>
          Check again
        </Button>
        <Button type="button" className="flex-1" onClick={onBack}>
          Another table
        </Button>
      </div>
    </div>
  );
}

/** The party is larger than the table: a choice staff make (EPIC-05/D6). */
export function ConfirmParty({
  message,
  pending,
  onConfirm,
  onBack,
}: {
  message: string;
  pending: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Lead>{message}</Lead>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onBack}>
          Another table
        </Button>
        <Button type="button" className="flex-1" aria-disabled={pending} onClick={onConfirm}>
          {pending ? "Seating…" : "Seat them anyway"}
        </Button>
      </div>
    </div>
  );
}
