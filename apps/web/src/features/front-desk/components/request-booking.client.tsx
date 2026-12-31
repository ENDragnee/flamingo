"use client";

import type { RequestBookingFormProps } from "@/shared/request-booking";
import { FreshBoard } from "./fresh-board.client";
import { BookingForm } from "./new-booking.client";

/**
 * The booking form for a room request from the website (FEATURE-0810, task
 * 10.2; EPIC-08/D11): filled in from the request, and saved by confirming it.
 */
export function RequestBookingForm({
  staffId,
  prefill,
  refusalOf,
  decided,
  onClose,
  send,
  ...saving
}: RequestBookingFormProps) {
  return (
    <FreshBoard staffId={staffId}>
      {(board) => (
        <BookingForm
          board={board}
          request={{ prefill, refusalOf, decided }}
          booking={{ ...saving, booked: null, send: (details) => send(details) }}
          onClose={onClose}
        />
      )}
    </FreshBoard>
  );
}
