"use client";

import type { BookingWithContact } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import Link from "next/link";
import { useMemo, useRef, type ReactNode } from "react";
import { nightsText } from "@/shared/inn-words";
import { partyText } from "@/shared/reservation-words";
import { venueClock } from "@/shared/venue-clock";
import { useNotice } from "../hooks/use-booking-form";
import { useBooking } from "../hooks/use-bookings";
import { useFolio } from "../hooks/use-folio";
import { useFolioPayment } from "../hooks/use-folio-payment";
import {
  BOOKING_STATUS,
  bookingRefusalText,
  fullDateText,
  idText,
  placeText,
} from "../view-models/bookings";
import { ChangeBooking } from "./change-booking.client";
import { ChangeStay } from "./change-stay.client";
import { CheckInBooking } from "./check-in-booking.client";
import { CheckOut } from "./check-out.client";
import { CloseBooking } from "./close-booking.client";
import { Folio } from "./folio.client";

interface BookingProps {
  id: string;
  staffId: string;
  /** For whoever holds `inn.folio.manage`, with the venue's time zone for its dates. */
  folio?: { timeZone: string };
}

/** One booking (EPIC-06/D26): the guest with their phone and ID, the room, the dates and the folio. */
export function Booking(props: BookingProps) {
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Link
        href="/bookings"
        className="inline-flex min-h-11 items-center self-start font-semibold underline-offset-4 hover:underline"
      >
        All bookings
      </Link>
      <Details {...props} />
    </div>
  );
}

function Details({ id, staffId, folio }: BookingProps) {
  const { booking, error } = useBooking(id, staffId);
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        {bookingRefusalText(error)}
      </p>
    );
  }
  if (!booking) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }
  return <Stay booking={booking} staffId={staffId} timeZone={folio?.timeZone ?? null} />;
}

interface StayProps {
  booking: BookingWithContact;
  staffId: string;
  /** `null` for someone who may not see the folio. */
  timeZone: string | null;
}

function Stay({ booking, staffId, timeZone }: StayProps) {
  const notice = useNotice(booking.id, staffId);
  const details = useRef<HTMLElement>(null);
  const clock = useMemo(() => (timeZone === null ? null : venueClock(timeZone)), [timeZone]);
  // Both the folio and the check-out take its payments.
  const { folio, error } = useFolio(booking, { staffId, allowed: clock !== null });
  const paying = useFolioPayment(folio, { folioId: booking.folioId, staffId });

  const { guest, guests, room, roomType, checkInDate, checkOutDate, nights, note } = booking;
  const status = BOOKING_STATUS[booking.status];
  const idDocument = idText(guest);
  return (
    <>
      {/* Only while it is so: the check-in may have gone through after all. */}
      {notice && booking.status === "booked" && (
        <p
          role="alert"
          className="rounded-lg border border-waiting bg-waiting-soft px-4 py-3 font-medium break-words text-waiting"
        >
          {notice}
        </p>
      )}
      <section
        ref={details}
        aria-label="Booking"
        tabIndex={-1}
        className="rounded-lg border bg-card p-5 outline-none"
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 text-lg font-bold break-words">{guest.fullName}</h2>
          <Badge tone={status.tone}>{status.label}</Badge>
        </header>
        <dl className="mt-4 flex flex-col divide-y border-t">
          <Detail label="Phone">{guest.phone}</Detail>
          {idDocument && <Detail label="ID">{idDocument}</Detail>}
          <Detail label="Guests">{partyText(guests)}</Detail>
          <Detail label="Room">
            {placeText(booking)}
            {/* A move may keep the rate of the type first booked (EPIC-06/D15). */}
            {room && <span className="text-muted-foreground">, booked as {roomType.name}</span>}
          </Detail>
          <Detail label="Dates">
            {fullDateText(checkInDate)} to {fullDateText(checkOutDate)}, {nightsText(nights)}
          </Detail>
          <Detail label="Note">
            <span className="whitespace-pre-wrap">{note ?? "No note."}</span>
          </Detail>
        </dl>
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <CloseBooking booking={booking} details={details} />
        <ChangeBooking booking={booking} staffId={staffId} />
        <ChangeStay booking={booking} staffId={staffId} details={details} />
        <CheckInBooking booking={booking} staffId={staffId} details={details} />
        <CheckOut
          booking={booking}
          staffId={staffId}
          folio={clock && { view: folio, error, clock }}
          paying={paying}
          details={details}
        />
      </div>
      {/* It opens at check-in (EPIC-06/D16). */}
      {clock && booking.folioId && (
        <Folio folio={folio} error={error} paying={paying} staffId={staffId} clock={clock} />
      )}
    </>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
