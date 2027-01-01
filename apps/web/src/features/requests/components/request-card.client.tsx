"use client";

import type { BookingRequest } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import Link from "next/link";
import { useId } from "react";
import type { VenueClock } from "@/shared/venue-clock";
import { noPlaceText, stepLabel, stepsFor, type Allowed, type Step } from "../view-models/deciding";
import {
  ageText,
  askedText,
  availabilityOf,
  decidedText,
  KIND_BADGE,
} from "../view-models/requests";

interface RequestCardProps {
  request: BookingRequest;
  /** The time, for how long ago it came. */
  now: number;
  clock: VenueClock;
  opensBookings: boolean;
  may: Allowed;
  onDecide: (request: BookingRequest, step: Step) => void;
}

const LINK =
  "font-semibold underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * One request, as v4's card: who asks for what, how to reach them, and
 * whether it is free, or what became of it. At the end, what this person may
 * do with an open one (EPIC-08/D11 to D13).
 */
export function RequestCard({
  request,
  now,
  clock,
  opensBookings,
  may,
  onDecide,
}: RequestCardProps) {
  const nameId = useId();
  const { guestName, phone, note, createdAt, declineReason, booking, reservation } = request;
  const kind = KIND_BADGE[request.kind];
  const { when, what } = askedText(request);
  const availability = availabilityOf(request.availability);
  const decided = decidedText(request, clock);
  const steps = stepsFor(request, may);
  const noPlace = noPlaceText(request, may);
  return (
    // "Load more" moves the focus to the first card it brought, or to its first button.
    <li
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-t-4 border-t-role-front-desk bg-card p-4 break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id={nameId} className="min-w-0 text-lg leading-6 font-bold">
          {guestName}
        </h2>
        <Badge tone={kind.tone}>{kind.label}</Badge>
      </div>
      <div>
        <p className="font-semibold">{when}</p>
        <p>{what}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 text-sm">
        <a href={`tel:${phone}`} className={`inline-flex min-h-11 items-center ${LINK}`}>
          {phone}
        </a>
        <time
          dateTime={createdAt}
          title={`${clock.date(createdAt)} ${clock.time(createdAt)}`}
          className="text-muted-foreground"
        >
          {ageText(createdAt, now)}
        </time>
      </div>
      {note && <p className="text-sm whitespace-pre-line text-muted-foreground">{note}</p>}
      {availability && (
        <Badge tone={availability.tone} className="self-start whitespace-normal">
          {availability.label}
        </Badge>
      )}
      {decided && (
        <div className="border-t pt-2 text-sm">
          <p>{decided}</p>
          {declineReason && <p className="text-muted-foreground">Reason: {declineReason}</p>}
          {booking && (
            <p>
              Booking:{" "}
              {opensBookings ? (
                <Link
                  href={`/bookings/${booking.id}`}
                  className={`inline-flex min-h-11 items-center ${LINK}`}
                >
                  {booking.label}
                </Link>
              ) : (
                booking.label
              )}
            </p>
          )}
          {reservation && <p>Reservation: {reservation.label}</p>}
        </div>
      )}
      {noPlace && <p className="text-sm font-medium">{noPlace}</p>}
      {steps.length > 0 && (
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          {steps.map((step) => (
            <Button
              key={step}
              type="button"
              variant={step === "book" ? "default" : "outline"}
              className="flex-auto"
              aria-describedby={nameId}
              onClick={() => onDecide(request, step)}
            >
              {stepLabel(step, request.kind)}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}
