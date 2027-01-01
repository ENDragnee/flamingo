"use client";

import type { BookingRequest } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useState, type ComponentType, type RefObject } from "react";
import { FormNote } from "@/shared/form-parts.client";
import type { RequestBookingFormProps } from "@/shared/request-booking";
import type { RequestReservationFormProps } from "@/shared/request-reservation";
import type { VenueClock } from "@/shared/venue-clock";
import { useDecision, useRequest, type Deciding } from "../hooks/use-deciding";
import {
  DECIDED_MEANWHILE,
  decisionRefusalOf,
  isDecided,
  overText,
  requestText,
  stepLabel,
  type Step,
} from "../view-models/deciding";
import { DeclineForm } from "./decline-form.client";
import { LinkBooking, LinkReservation } from "./link-form.client";

interface DecideRequestProps {
  /** The request as its card showed it. */
  request: BookingRequest;
  step: Step;
  open: boolean;
  staffId: string;
  clock: VenueClock;
  BookingForm: ComponentType<RequestBookingFormProps>;
  ReservationForm: ComponentType<RequestReservationFormProps>;
  /** They may choose a table for a reservation. */
  seesTables: boolean;
  /** Where the focus goes once the card is gone. */
  outcome: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDone: (request: BookingRequest) => void;
}

/**
 * The sheet that decides one request (FEATURE-0810, task 10.2; EPIC-08/D11 to
 * D13). It is above the list, not in the card: a request that someone else
 * decides leaves the list at once, and the sheet stays to say so. Give it a
 * `key` for each time it is opened.
 */
export function DecideRequest({
  request: shown,
  step,
  open,
  staffId,
  clock,
  BookingForm,
  ReservationForm,
  seesTables,
  outcome,
  onClose,
  onDone,
}: DecideRequestProps) {
  const [done, setDone] = useState(false);
  const { request, problem, retry } = useRequest(shown.id, staffId, open);
  const deciding = useDecision(shown, (decided) => {
    setDone(true);
    onDone(decided);
  });
  const { pending, error } = deciding;
  // While this person's own decision is on its way, it may be the one that was read.
  const over = pending
    ? null
    : ((request && overText(request, staffId, clock)) ??
      (isDecided(error) ? DECIDED_MEANWHILE : null));
  const close = () => {
    // Whether it went through is about to be known.
    if (!pending) onClose();
  };
  const form = { staffId, deciding, onClose: close };

  return (
    <Sheet
      open={open}
      title={stepLabel(step, shown.kind)}
      description={requestText(shown)}
      {...((done || over !== null) && { finalFocus: outcome })}
      {...(step === "book" && { className: "min-[640px]:w-[40rem]" })}
      onClose={close}
    >
      {over !== null && <FormNote>{over}</FormNote>}
      {problem ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            {problem}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : !request ? (
        <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
      ) : step === "book" ? (
        request.kind === "room" ? (
          <MakeBooking
            {...form}
            request={request}
            decided={over !== null}
            BookingForm={BookingForm}
          />
        ) : (
          <MakeReservation
            {...form}
            request={request}
            decided={over !== null}
            seesTables={seesTables}
            ReservationForm={ReservationForm}
          />
        )
      ) : over !== null ? null : step === "decline" ? (
        <DeclineForm {...form} request={request} />
      ) : request.kind === "room" ? (
        <LinkBooking {...form} request={request} />
      ) : (
        <LinkReservation {...form} request={request} clock={clock} />
      )}
    </Sheet>
  );
}

interface MakeProps {
  request: NonNullable<ReturnType<typeof useRequest>["request"]>;
  deciding: Deciding;
  decided: boolean;
  onClose: () => void;
}

interface MakeBookingProps extends MakeProps {
  staffId: string;
  BookingForm: ComponentType<RequestBookingFormProps>;
}

/** The inn's own form, filled in from the request. What was typed stays when it is decided. */
function MakeBooking({
  request,
  staffId,
  deciding,
  decided,
  BookingForm,
  onClose,
}: MakeBookingProps) {
  // A decided request has nothing to start from any more.
  const [prefill] = useState(() =>
    request.prefill?.kind === "room" ? request.prefill.booking : null,
  );
  if (!prefill) return null;
  const { send, clear, pending, error, unanswered } = deciding;
  return (
    <BookingForm
      staffId={staffId}
      prefill={prefill}
      send={(booking) => send({ to: "booking", body: { version: request.version, booking } })}
      clear={clear}
      pending={pending}
      error={error}
      refusalOf={(failure) => decisionRefusalOf(failure, "room")}
      unanswered={unanswered}
      decided={decided}
      onClose={onClose}
    />
  );
}

interface MakeReservationProps extends MakeProps {
  seesTables: boolean;
  ReservationForm: ComponentType<RequestReservationFormProps>;
}

/** The lounge's own form, as `MakeBooking` has the inn's. */
function MakeReservation({
  request,
  deciding,
  decided,
  seesTables,
  ReservationForm,
  onClose,
}: MakeReservationProps) {
  // A decided request has nothing to start from any more.
  const [prefill] = useState(() =>
    request.prefill?.kind === "lounge" ? request.prefill.reservation : null,
  );
  if (!prefill) return null;
  const { send, clear, pending, error, unanswered } = deciding;
  return (
    <ReservationForm
      prefill={prefill}
      sectionName={request.lounge?.section?.name ?? null}
      seesTables={seesTables}
      send={(reservation) =>
        send({ to: "reservation", body: { version: request.version, reservation } })
      }
      clear={clear}
      pending={pending}
      error={error}
      refusalOf={(failure) => decisionRefusalOf(failure, "lounge")}
      unanswered={unanswered}
      decided={decided}
      onClose={onClose}
    />
  );
}
