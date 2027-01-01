"use client";

import type { SeatReservation as SeatBody } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useRouter } from "next/navigation";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { partyText } from "@/shared/reservation-words";
import type { SeatReservationProps } from "@/shared/seat-reservation";
import { useSeatableTables, useSeating } from "../hooks/use-seating";
import { needsWaiter, seatingProblem, straightTo } from "../view-models/seating";
import { ConfirmParty, FreeTables, NoWaiter, WhoServes } from "./seat-steps.client";

/**
 * "Seat" on a booking (FEATURE-0503, task 3.6; EPIC-05/D8, D16): straight to
 * the booked table when it is free, else its sheet asks for a free table, for
 * who serves one that has no waiter, and about a party larger than the table.
 */
export function SeatReservation(props: SeatReservationProps) {
  const [busy, setBusy] = useState(false);
  const onBusy = (now: boolean) => {
    setBusy(now);
    props.onBusy?.(now);
  };
  // What has begun goes on when the booking is seated, or its time ends, meanwhile.
  return props.offered || busy ? <Seat {...props} onBusy={onBusy} /> : null;
}

type Step =
  | { at: "tables" }
  | { at: "waiter"; tableId: string }
  | { at: "confirm"; message: string; body: SeatBody };

const TABLES: Step = { at: "tables" };

function Seat({
  booking,
  seater,
  returnFocus,
  onOutcome,
  onBusy,
  waiting = false,
  children,
}: SeatReservationProps & { onBusy: (busy: boolean) => void }) {
  const { guestName, partySize, table: booked, section } = booking;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(TABLES);
  const [reading, setReading] = useState(false);
  const [sent, setSent] = useState<SeatBody | null>(null);
  const [seen, setSeen] = useState<Error | null>(null);
  // Goes up when the screen is left: an answer that comes later must not take anyone to a bill.
  const visit = useRef(0);
  const sentOn = useRef(0);

  const finish = () => {
    setOpen(false);
    setStep(TABLES);
    setReading(false);
    onBusy(false);
  };
  const { tables, error: unread, read, readAgain } = useSeatableTables(booking, open);
  const { send, clear, pending, refusal, error } = useSeating(booking, {
    onOutcome: (outcome) => {
      finish();
      onOutcome(outcome);
    },
    onSeated: ({ billId }) => {
      if (seater.opensBills && billId && sentOn.current === visit.current) {
        router.push(`/floor/bills/${billId}`);
      }
    },
  });
  const problem = refusal && seatingProblem(error, guestName);

  // A refusal is the sheet's to say, also when "Seat" went straight to the table.
  if (problem && error !== seen) {
    setSeen(error);
    setOpen(true);
    if (problem.kind === "confirm" && sent) {
      setStep({ at: "confirm", message: problem.message, body: sent });
    } else if (step.at === "confirm") {
      setStep(TABLES);
    }
  }

  // Next keeps this screen when it is left.
  const leave = useEffectEvent(() => {
    visit.current += 1;
    finish();
  });
  useLayoutEffect(() => () => leave(), []);

  const seat = (body: SeatBody) => {
    if (pending) return;
    sentOn.current = visit.current;
    setSent(body);
    send(body);
  };

  const start = async () => {
    if (reading || pending || waiting) return;
    const startedOn = visit.current;
    onBusy(true);
    setReading(true);
    // One that fails is read again by the sheet, which says why.
    const free = await read().catch(() => []);
    if (startedOn !== visit.current) return;
    setReading(false);
    const straight = straightTo(free, seater);
    if (straight) {
      seat({ tableId: straight.id });
      return;
    }
    const own = free.find((table) => table.booked);
    setStep(own ? { at: "waiter", tableId: own.id } : TABLES);
    setOpen(true);
  };

  const back = () => {
    if (pending) return;
    clear();
    setStep(TABLES);
  };

  const content = () => {
    const readProblem = unread && seatingProblem(unread, guestName);
    const over = [problem, pending ? null : readProblem].find((one) => one?.kind === "over");
    if (over) {
      return (
        <p role="alert" className="font-medium text-destructive">
          {over.message}
        </p>
      );
    }
    if (step.at === "confirm") {
      const { message, body } = step;
      return (
        <ConfirmParty
          message={message}
          pending={pending}
          onConfirm={() => seat({ ...body, confirmOverCapacity: true })}
          onBack={back}
        />
      );
    }
    if (!tables) {
      return readProblem ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            {readProblem.message}
          </p>
          <Button type="button" variant="outline" onClick={readAgain}>
            Try again
          </Button>
        </div>
      ) : (
        <div aria-hidden="true" className="h-32 animate-pulse rounded-md bg-secondary" />
      );
    }
    // A table that was taken, or given a waiter, meanwhile has nothing to ask.
    const asked =
      step.at === "waiter"
        ? tables.find((table) => table.id === step.tableId && needsWaiter(table, seater))
        : undefined;
    if (asked && seater.unassigned === "nobody") {
      return <NoWaiter label={asked.label} onCheck={readAgain} onBack={back} />;
    }
    if (asked) {
      return (
        <WhoServes
          key={asked.id}
          label={asked.label}
          pending={pending}
          problem={problem}
          onEdit={clear}
          onSeat={(ownerId) => seat({ tableId: asked.id, ownerId })}
          onBack={back}
        />
      );
    }
    return (
      <FreeTables
        booking={booking}
        tables={tables}
        seater={seater}
        seatingAt={pending ? (sent?.tableId ?? null) : null}
        problem={problem?.message ?? null}
        onPick={(table) => {
          if (pending) return;
          clear();
          if (needsWaiter(table, seater)) setStep({ at: "waiter", tableId: table.id });
          else seat({ tableId: table.id });
        }}
      />
    );
  };

  return (
    <>
      <Button
        type="button"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={reading || pending || waiting}
        onClick={() => void start()}
      >
        {(reading || pending) && !open ? "Seating…" : children}
      </Button>
      <Sheet
        open={open}
        title={`Seat ${guestName}`}
        description={`${partyText(partySize)}, ${booked?.label ?? `any table in ${section.name}`}`}
        finalFocus={returnFocus}
        onClose={() => {
          // Whether it went through is about to be known.
          if (pending) return;
          clear();
          finish();
        }}
      >
        {content()}
      </Sheet>
    </>
  );
}
