"use client";

import type { BookingRequest } from "@waldo/api-client";
import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Chips } from "@/shared/chips.client";
import type { RequestBookingFormProps } from "@/shared/request-booking";
import type { RequestReservationFormProps } from "@/shared/request-reservation";
import { venueClock } from "@/shared/venue-clock";
import { useOpenCounts } from "../hooks/use-requests";
import { doneText, type Allowed, type Step } from "../view-models/deciding";
import { kindChips, viewChips, type Filter } from "../view-models/requests";
import { DecideRequest } from "./decide-request.client";
import { RequestList } from "./request-list.client";

interface RequestsProps {
  staffId: string;
  /** They may open the booking a request became. */
  opensBookings: boolean;
  may: Allowed;
  /** The inn's booking form, from the route: the slices do not import each other. */
  BookingForm: ComponentType<RequestBookingFormProps>;
  /** The lounge's reservation form, from the route too. */
  ReservationForm: ComponentType<RequestReservationFormProps>;
  /** The venue's, which every date and time here is in. */
  timeZone: string;
}

/**
 * The room and table requests guests send from the website (FEATURE-0810,
 * task 10.1; EPIC-08/D22), after v4's `webV`: the open ones, oldest first,
 * and those confirmed and declined, by kind. An open one is confirmed or
 * declined in a sheet (task 10.2), and what became of it is said above the list.
 */
export function Requests({
  staffId,
  opensBookings,
  may,
  BookingForm,
  ReservationForm,
  timeZone,
}: RequestsProps) {
  const [filter, setFilter] = useState<Filter>({ view: "open", kind: "all" });
  const counts = useOpenCounts(staffId);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);
  /** The last request a sheet was opened for; `turn` makes each opening a new sheet. */
  const [chosen, setChosen] = useState<{
    request: BookingRequest;
    step: Step;
    turn: number;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<BookingRequest | null>(null);
  const outcome = useRef<HTMLDivElement>(null);

  // Next keeps this screen when it is left.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setDone(null);
    },
    [],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Chips
          legend="Which requests"
          options={viewChips(counts)}
          selected={filter.view}
          onSelect={(view) => setFilter((current) => ({ ...current, view }))}
        />
        <Chips
          legend="Room or table"
          options={kindChips(filter.view, counts)}
          selected={filter.kind}
          onSelect={(kind) => setFilter((current) => ({ ...current, kind }))}
        />
      </div>
      {/* The focus comes here once the card it was on is gone. */}
      <div
        ref={outcome}
        tabIndex={-1}
        className={done ? "flex flex-wrap items-center gap-x-3 outline-none" : "sr-only"}
      >
        <output className="font-semibold break-words text-ready">{done && doneText(done)}</output>
        {done?.booking && opensBookings && (
          <Link
            href={`/bookings/${done.booking.id}`}
            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            Open the booking
          </Link>
        )}
      </div>
      <RequestList
        key={`${filter.view}:${filter.kind}`}
        filter={filter}
        staffId={staffId}
        opensBookings={opensBookings}
        clock={clock}
        may={may}
        onDecide={(request, step) => {
          setDone(null);
          setChosen((last) => ({ request, step, turn: (last?.turn ?? 0) + 1 }));
          setOpen(true);
        }}
      />
      {chosen && (
        <DecideRequest
          key={chosen.turn}
          request={chosen.request}
          step={chosen.step}
          open={open}
          staffId={staffId}
          clock={clock}
          BookingForm={BookingForm}
          ReservationForm={ReservationForm}
          seesTables={may.seesTables}
          outcome={outcome}
          onClose={() => setOpen(false)}
          onDone={(request) => {
            setDone(request);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
