"use client";

import type { Reservation, ReservationListView } from "@waldo/api-client";
import { cn } from "@waldo/ui/lib/utils";
import { useLayoutEffect, useMemo, useState } from "react";
import { Chips } from "@/shared/chips.client";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import type { Seater } from "@/shared/seat-reservation";
import { useNow } from "@/shared/use-now.client";
import { venueClock } from "@/shared/venue-clock";
import { useReservations, useTableWaiters } from "../hooks/use-reservations";
import { isForWaiter, VIEWS } from "../view-models/reservations";
import { ChangeReservation } from "./change-reservation.client";
import { NewReservation } from "./new-reservation.client";
import { ReservationRow } from "./reservation-row.client";

interface ReservationsProps {
  staffId: string;
  /** A waiter's Today starts on their own tables, with "All" beside it. */
  isWaiter: boolean;
  /** They may cancel a booking or mark it a no-show. */
  mayClose: boolean;
  /** They may seat guests, and so say that they left without ordering. */
  maySeat: boolean;
  /** They may book guests and change their bookings. */
  mayBook?: boolean;
  /** They may read the sections and tables, which a new booking is made from. */
  seesTables?: boolean;
  /** What they can do besides, when they seat guests. */
  seater: Seater;
  /** The venue's, which reservation times are in. */
  timeZone: string;
}

const WHOSE = [
  { value: "mine", label: "My tables" },
  { value: "all", label: "All" },
] as const;

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * The Reservations list (FEATURE-0505, task 5.5): today's, those coming up
 * and past ones, in the server's order, each with its guest, party, time,
 * place, status and what can be done with it (task 4.6).
 */
export function Reservations({
  staffId,
  isWaiter,
  mayClose,
  maySeat,
  mayBook = false,
  seesTables = false,
  seater,
  timeZone,
}: ReservationsProps) {
  const [view, setView] = useState<ReservationListView>("today");
  const [whose, setWhose] = useState<"mine" | "all">("mine");
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const [changing, setChanging] = useState<Reservation | null>(null);
  const { counts, reservations, error } = useReservations(view, staffId);
  const { waiters, failed } = useTableWaiters(isWaiter);
  const now = useNow();
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(
    () => () => {
      setOutcome(NOTHING_YET);
      setChanging(null);
    },
    [],
  );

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
      {mayBook && seesTables && <NewReservation clock={clock} onOutcome={setOutcome} />}
      <Chips
        legend="When"
        options={VIEWS.map((one) => ({
          value: one.view,
          label: one.label,
          count: counts?.[one.view],
        }))}
        selected={view}
        onSelect={(next) => {
          setView(next);
          setOutcome(NOTHING_YET);
        }}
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
      {/* With nothing to say it takes no room, and stays for what it says next. */}
      <div className={cn(!outcome.done && !outcome.refusal && "-mb-4")}>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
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
              mayClose={mayClose}
              maySeat={maySeat}
              seater={seater}
              now={now}
              onOutcome={setOutcome}
              onChange={
                mayBook
                  ? () => {
                      setOutcome(NOTHING_YET);
                      setChanging(reservation);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      <ChangeReservation
        chosen={changing}
        reservations={reservations}
        clock={clock}
        seesTables={seesTables}
        onClose={() => setChanging(null)}
        onOutcome={setOutcome}
      />
    </div>
  );
}
