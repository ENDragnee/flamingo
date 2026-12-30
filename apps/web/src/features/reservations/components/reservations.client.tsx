"use client";

import type { ReservationListView } from "@waldo/api-client";
import { useMemo, useState } from "react";
import { venueClock } from "@/shared/venue-clock";
import { useReservations, useTableWaiters } from "../hooks/use-reservations";
import { isForWaiter, VIEWS } from "../view-models/reservations";
import { Chips } from "./chips.client";
import { ReservationRow } from "./reservation-row.client";

interface ReservationsProps {
  staffId: string;
  /** A waiter's Today starts on their own tables, with "All" beside it. */
  isWaiter: boolean;
  /** The venue's, which reservation times are in. */
  timeZone: string;
}

const WHOSE = [
  { value: "mine", label: "My tables" },
  { value: "all", label: "All" },
] as const;

/**
 * The Reservations list (FEATURE-0505, task 5.5): today's, those coming up
 * and past ones, in the server's order, each with its guest, party, time,
 * place and status.
 */
export function Reservations({ staffId, isWaiter, timeZone }: ReservationsProps) {
  const [view, setView] = useState<ReservationListView>("today");
  const [whose, setWhose] = useState<"mine" | "all">("mine");
  const { counts, reservations, error } = useReservations(view, staffId);
  const { waiters, failed } = useTableWaiters(isWaiter);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);

  const choosesWhose = isWaiter && view === "today";
  const mineOnly = choosesWhose && whose === "mine";
  const { label, empty } = VIEWS.find((one) => one.view === view)!;

  // Without the tables' waiters nothing is hidden, rather than a booking missed.
  const waiting = !reservations || (mineOnly && !waiters && !failed);
  const shown =
    mineOnly && waiters
      ? reservations?.filter((one) => isForWaiter(one, waiters, staffId))
      : reservations;

  return (
    <div className="flex flex-col gap-4">
      <Chips
        legend="When"
        options={VIEWS.map((one) => ({
          value: one.view,
          label: one.label,
          count: counts?.[one.view],
        }))}
        selected={view}
        onSelect={setView}
      />
      {choosesWhose && (
        <div className="flex flex-col gap-1.5">
          <Chips legend="Whose tables" options={WHOSE} selected={whose} onSelect={setWhose} />
          {mineOnly && (
            <p className="text-sm text-muted-foreground">
              {failed
                ? "Couldn't check which tables are yours, so every reservation shows."
                : "Your tables, unassigned tables and bookings with no table yet."}
            </p>
          )}
        </div>
      )}
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          Couldn&apos;t load the reservations. Reload the page to try again.
        </p>
      ) : waiting ? (
        <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
      ) : !shown?.length ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {reservations.length > 0 ? "None for your tables today." : empty}
        </p>
      ) : (
        <ul aria-label={label} className="divide-y rounded-lg border bg-card">
          {shown.map((reservation) => (
            <ReservationRow
              key={reservation.id}
              reservation={reservation}
              view={view}
              clock={clock}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
