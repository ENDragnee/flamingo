"use client";

import type { Reservation, ReservationListView } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useRef } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { partyText } from "@/shared/reservation-words";
import type { Seater } from "@/shared/seat-reservation";
import type { VenueClock } from "@/shared/venue-clock";
import { lengthText, RESERVATION_STATUS, warningOf } from "../view-models/reservations";
import { ReservationActions } from "./reservation-actions.client";

interface ReservationRowProps {
  reservation: Reservation;
  view: ReservationListView;
  clock: VenueClock;
  mayClose: boolean;
  maySeat: boolean;
  seater: Seater;
  now: number;
  onOutcome: (outcome: QueueOutcome) => void;
  /** Opens the form to change it, for whoever may book. */
  onChange?: (() => void) | undefined;
}

/**
 * One reservation: when, who, where, its status and what can be done with
 * it. Columns on a tablet, stacked on a phone.
 */
export function ReservationRow({
  reservation,
  view,
  clock,
  mayClose,
  maySeat,
  seater,
  now,
  onOutcome,
  onChange,
}: ReservationRowProps) {
  const row = useRef<HTMLLIElement>(null);
  const { guestName, partySize, phone, note, startsAt, minutes, table, section } = reservation;
  const status = RESERVATION_STATUS[reservation.status];
  const warning = warningOf(reservation, view);
  return (
    <li
      ref={row}
      // An action's button goes once it is done, so focus comes back here.
      tabIndex={-1}
      className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-2 p-4 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,10rem)_9.5rem] outline-none"
    >
      <div>
        <time dateTime={startsAt} className="block text-lg leading-6 font-bold">
          {clock.time(startsAt)}
        </time>
        <span className="block text-sm text-muted-foreground">{clock.date(startsAt)}</span>
        <span className="block text-sm text-muted-foreground">{lengthText(minutes)}</span>
      </div>
      <div className="min-w-0 break-words">
        <b>{guestName}</b>, {partyText(partySize)}
        {phone && <span className="block text-sm text-muted-foreground">{phone}</span>}
        {note && <span className="block text-sm text-muted-foreground">{note}</span>}
      </div>
      <div className="col-start-2 min-w-0 break-words sm:col-start-auto">
        {table ? (
          <>
            <b>{table.label}</b>
            <span className="text-sm text-muted-foreground sm:block"> {section.name}</span>
          </>
        ) : (
          `Any table in ${section.name}`
        )}
      </div>
      <div className="col-start-2 flex flex-wrap content-start items-start gap-1.5 sm:col-start-auto">
        <Badge tone={status.tone}>{status.label}</Badge>
        {warning && <Badge tone="waiting">{warning}</Badge>}
      </div>
      <ReservationActions
        reservation={reservation}
        clock={clock}
        mayClose={mayClose}
        maySeat={maySeat}
        seater={seater}
        now={now}
        row={row}
        onOutcome={onOutcome}
        onChange={onChange}
      />
    </li>
  );
}
