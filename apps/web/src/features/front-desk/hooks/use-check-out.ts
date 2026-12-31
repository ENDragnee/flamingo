"use client";

import { useQueryClient } from "@tanstack/react-query";
import { checkOutBooking, type BookingWithContact, type Folio, type Stay } from "@waldo/api-client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import { checkedOutText, checkOutRefusalText } from "../view-models/check-out";
import { bookingKey } from "./use-bookings";
import { useShowFolio } from "./use-folio";

/** Every open list and board: the booking, its folio and its room all change. */
const EVERYTHING = [] as const;

/**
 * A check-out as it is sent. The API keeps a refusal under its
 * `Idempotency-Key` too, so what was on the folio belongs to the key: once it
 * is paid, the same check-out is a new request.
 */
interface SentCheckOut {
  version: number;
  lines: number | null;
}

/**
 * Checks the guest out (EPIC-06/D13). `onDone` is for when they are out by
 * this request; anything else is `error`, for the sheet to say.
 */
export function useCheckOut(
  booking: BookingWithContact,
  {
    folio,
    staffId,
    onDone,
  }: {
    folio: Folio | null | undefined;
    staffId: string;
    onDone: (outcome: QueueOutcome) => void;
  },
) {
  const queryClient = useQueryClient();
  const showFolio = useShowFolio(staffId);
  const { send, clear, pending, error, unanswered } = useSheetAction<SentCheckOut, Stay>(
    {
      name: booking.guest.fullName,
      send: ({ version }, headers) =>
        sendStep(
          checkOutBooking({
            path: { id: booking.id },
            body: { version },
            headers,
            throwOnError: true,
          }),
        ),
      doneText: (_, { booking: now }) => checkedOutText(booking, now),
      refusalOf: (failure) => ({
        message: checkOutRefusalText(failure, { takesPayments: true }),
        fields: {},
      }),
      queryKey: EVERYTHING,
      // A booking that was changed can still be checked out, so the sheet stays.
      onOutcome: (outcome) => {
        if (outcome.done) onDone(outcome);
      },
      onDone: ({ booking: now, folio: closed }) => {
        queryClient.setQueryData(bookingKey(booking.id, staffId), now);
        // Someone who may not see the folio has none to show.
        if (folio) showFolio(closed);
      },
    },
    { keepsUnanswered: true },
  );
  return {
    send: () => send({ version: booking.version, lines: folio?.lines.length ?? null }),
    clear,
    pending,
    error,
    unanswered,
  };
}
