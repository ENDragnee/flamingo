import type { ReactNode, RefObject } from "react";
import type { QueueOutcome } from "./queue-action.client";

/** What seating needs to know of a booking; the list and the table board both have it. */
export interface SeatingBooking {
  id: string;
  guestName: string;
  partySize: number;
  /** The booked table; `null` for a booking of any table in the section. */
  table: { id: string; label: string } | null;
  section: { name: string };
}

/** Seating opens this long before the start (EPIC-05/D8). */
const OPENS_BEFORE_MS = 2 * 60 * 60_000;

/** Whether a booking can be seated now: from 2 hours before its start until its end. */
export const seatingOpen = (
  { startsAt, endsAt }: { startsAt: string; endsAt: string },
  now: number,
): boolean =>
  now >= new Date(startsAt).getTime() - OPENS_BEFORE_MS && now < new Date(endsAt).getTime();

/** What someone who may seat guests can do besides (EPIC-05/D8). */
export interface Seater {
  /**
   * Who gets the bill of a table that has no waiter: the person seating, as a
   * waiter does; a waiter they choose; or nobody, for someone who would have
   * to choose but may not read who the waiters are.
   */
  unassigned: "theirs" | "chosen" | "nobody";
  /** They may open a bill's screen, and go there once the guests are seated. */
  opensBills: boolean;
}

/**
 * Front desk would have to choose the waiter and can't read them yet: once
 * they can, `listsWaiters` is all that changes here (EPIC-05, task 3.6).
 */
export const seaterOf = ({
  opensBills,
  listsWaiters,
}: {
  opensBills: boolean;
  listsWaiters: boolean;
}): Seater => ({
  unassigned: listsWaiters ? "chosen" : opensBills ? "theirs" : "nobody",
  opensBills,
});

/**
 * "Seat", with the sheet that asks what it needs to know. The reservations
 * slice has it, and a route can hand it to another one (ARCH-007 §15).
 */
export interface SeatReservationProps {
  booking: SeatingBooking;
  /** Seating is open. What has begun goes on when this turns false. */
  offered: boolean;
  seater: Seater;
  /** Where focus goes once the button is gone. */
  returnFocus: RefObject<HTMLElement | null>;
  onOutcome: (outcome: QueueOutcome) => void;
  /**
   * Seating has begun, or is over. Keep it in the page in between: the board
   * can hear that the guests are seated before the answer with their bill.
   */
  onBusy?: (busy: boolean) => void;
  /** Something else is under way on the screen, so a tap does nothing yet. */
  waiting?: boolean;
  /** What the button says. */
  children: ReactNode;
}
