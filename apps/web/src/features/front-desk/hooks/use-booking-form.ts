"use client";

import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ApiError,
  cancelBooking,
  changeBookingDeparture,
  checkInBooking,
  createBooking,
  getInnAvailabilityOptions,
  listCheckInRoomsOptions,
  markBookingNoShow,
  moveBookingRoom,
  updateBooking,
  type BookingWithContact,
  type CheckIn,
  type CreateBooking,
  type Stay,
  type UpdateBooking,
} from "@waldo/api-client";
import { useRef, useState } from "react";
import { isUnanswered, refusalReason } from "@/shared/api-refusal";
import { useQueueAction, type QueueOutcome } from "@/shared/queue-action.client";
import { bookedText, bookingRefusalOf, isStale } from "../view-models/booking-form";
import {
  checkedInText,
  checkInRefusalText,
  lateCheckInText,
  startedLateText,
} from "../view-models/check-in";
import { closedText, closingRefusalOf, lateText, type Ending } from "../view-models/closing";
import {
  stayChangedText,
  stayOverText,
  type OtherRoom,
  type StayChange,
} from "../view-models/stay-change";

/** Every open list and board, as a live signal reads them again (ARCH-007 §7). */
const EVERYTHING = [] as const;

/** The free rooms per type for the nights `[from, to)`; no nights, no question (EPIC-06/D7). */
export function useAvailability(stay: { from: string; to: string } | null) {
  const { data, error, isPlaceholderData } = useQuery({
    ...getInnAvailabilityOptions({ query: stay ?? { from: "", to: "" } }),
    enabled: stay !== null,
    // The types stay in place while other dates are read, without their counts.
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  return {
    types: data?.data.types,
    /** The counts are for these dates. */
    current: stay !== null && data !== undefined && !isPlaceholderData,
    failed: stay !== null && !data && error !== null,
  };
}

/**
 * Sends a write that has an `Idempotency-Key`. While the first copy of a
 * request is still being handled, a retry of it is refused with a `conflict`
 * that has no reason. That is no answer either, and has to keep its key.
 */
export async function sendStep<T>(request: Promise<{ data: { data: T } }>): Promise<T> {
  try {
    return (await request).data.data;
  } catch (error) {
    if (error instanceof ApiError && error.code === "conflict" && !refusalReason(error)) {
      throw new ApiError(0, "in_progress", error.message);
    }
    throw error;
  }
}

/** The ID and the ready room for a guest who stays from now. */
export type Arrival = Omit<CheckIn, "version">;

/** Checks the guest of a saved booking in (EPIC-06/D11). */
const sendCheckIn = (
  id: string,
  body: CheckIn,
  headers: { "idempotency-key": string },
): Promise<Stay> => sendStep(checkInBooking({ path: { id }, headers, body, throwOnError: true }));

interface NewBookingOptions {
  onDone: (text: string, booking: BookingWithContact) => void;
  /** It is booked, and the check-in was refused. */
  onNotCheckedIn: (booking: BookingWithContact, why: string) => void;
}

/**
 * Books, and for a walk-in then checks in: two requests, each with its own
 * `Idempotency-Key` (EPIC-06/D8, D11, D26). Once there is a booking, sending
 * again only checks in, so it is never booked twice.
 */
export function useNewBooking({ onDone, onNotCheckedIn }: NewBookingOptions) {
  const [booked, setBooked] = useState<BookingWithContact | null>(null);
  const arrival = useRef<Arrival | null>(null);
  // What became of it is said through `onDone`, and a refusal through `error`.
  const quiet = {
    name: "",
    doneText: () => "",
    refusalOf: bookingRefusalOf,
    queryKey: EVERYTHING,
    onOutcome: () => undefined,
  };

  const checkIn = useQueueAction<{ booking: BookingWithContact; arrival: Arrival }, Stay>({
    ...quiet,
    send: async ({ booking, arrival: body }, headers) => {
      try {
        return await sendCheckIn(booking.id, { ...body, version: booking.version }, headers);
      } catch (error) {
        if (!isUnanswered(error)) onNotCheckedIn(booking, checkInRefusalText(error));
        throw error;
      }
    },
    onDone: ({ booking }) => onDone(checkedInText(booking), booking),
  });

  const book = useQueueAction<CreateBooking, BookingWithContact>({
    ...quiet,
    send: (body, headers) => sendStep(createBooking({ body, headers, throwOnError: true })),
    onDone: (booking) => {
      if (!arrival.current) {
        onDone(bookedText(booking), booking);
        return;
      }
      setBooked(booking);
      checkIn.act({ booking, arrival: arrival.current });
    },
  });

  const error = checkIn.error ?? book.error;
  return {
    send: (details: CreateBooking, now: Arrival | null) => {
      arrival.current = now;
      if (booked && now) checkIn.act({ booking: booked, arrival: now });
      else if (!booked) book.act(details);
    },
    clear: () => {
      setBooked(null);
      book.clear();
      checkIn.clear();
    },
    /** Saved, with the check-in still to go through. */
    booked,
    pending: book.pending !== null || checkIn.pending !== null,
    error,
    /** No answer came: only the very same request may be sent again. */
    unanswered: error !== null && isUnanswered(error),
  };
}

/** The rooms a booking can be checked in to, whatever their status, live like every list. */
export function useCheckInRooms({ id, status }: BookingWithContact) {
  const { data, error } = useQuery({
    ...listCheckInRoomsOptions({ path: { id } }),
    enabled: status === "booked",
    staleTime: 0,
    // An answer such as "The guest is checked in" stays the same.
    retry: (failures, failure) => isUnanswered(failure) && failures < 3,
  });
  return {
    rooms: data?.data,
    error: data ? null : error,
    /** The last read failed, so these are from before it. */
    outdated: error !== null,
  };
}

/** A check-in as it was sent, with the room's number to speak of it. */
interface SentCheckIn {
  arrival: Arrival;
  room: { id: string; number: string };
  version: number;
}

/**
 * Checks a saved booking in (EPIC-06/D11). `onOutcome` is for when it is
 * over: done, or someone else was first. Any other refusal is `error`, for
 * the form to say with what was typed.
 */
export function useCheckIn(
  booking: BookingWithContact,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const [sent, setSent] = useState<SentCheckIn | null>(null);
  const { act, clear, pending, error } = useQueueAction<SentCheckIn, Stay>({
    name: booking.guest.fullName,
    send: async ({ arrival, version }, headers) => {
      try {
        return await sendCheckIn(booking.id, { ...arrival, version }, headers);
      } catch (failure) {
        const late = lateCheckInText(failure);
        if (late) onOutcome({ done: null, refusal: late });
        throw failure;
      }
    },
    doneText: (_, { booking: now }) =>
      [checkedInText(now), startedLateText(booking, now)].filter(Boolean).join(" "),
    refusalOf: (failure) => ({ message: checkInRefusalText(failure), fields: {} }),
    queryKey: EVERYTHING,
    // A booking that was changed can still be checked in, so the form stays.
    onOutcome: (outcome) => {
      if (outcome.done) onOutcome(outcome);
    },
  });
  return {
    send: (step: SentCheckIn) => {
      setSent(step);
      act(step);
    },
    /** What was sent last, to send the very same again. */
    sent,
    clear,
    pending: pending !== null,
    error,
    /** No answer came: only the very same request may be sent again. */
    unanswered: error !== null && isUnanswered(error),
  };
}

/** Changes a booking, guarded by its version (EPIC-06/D9). */
export function useChangeBooking({ id }: BookingWithContact) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (body: UpdateBooking) => updateBooking({ path: { id }, body, throwOnError: true }),
    // Also after a refusal: the counts it was made from were old.
    onSettled: () => queryClient.invalidateQueries(),
  });
  return {
    /** `onSettled` runs once the form should show what is saved. */
    save: (
      body: UpdateBooking,
      { onSaved, onStale }: { onSaved: () => void; onStale: () => void },
    ) =>
      change.mutate(body, {
        onSuccess: onSaved,
        onError: (error) => {
          if (isStale(error)) onStale();
        },
      }),
    clear: change.reset,
    pending: change.isPending,
    error: change.error,
  };
}

/** A stay's change as it was sent, with the room it was for: another one, or the guest's own. */
interface SentStayChange {
  change: StayChange;
  room: { number: string } | null;
  typeName: OtherRoom["roomType"]["name"];
}

/**
 * Changes a checked-in guest's departure, room or both, guarded by the
 * booking's version (EPIC-06/D14, D15). Neither route takes an
 * `Idempotency-Key`: a second copy is refused as changed. `onOutcome` is for
 * when it is over: done, or the guest is no longer in.
 */
export function useChangeStay(
  booking: BookingWithContact,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const queryClient = useQueryClient();
  const { mutate, reset, isPending, error, variables } = useMutation({
    mutationFn: async ({ change }: SentStayChange): Promise<BookingWithContact> => {
      const path = { id: booking.id };
      return change.kind === "move"
        ? (await moveBookingRoom({ path, body: change.body, throwOnError: true })).data.data
        : (await changeBookingDeparture({ path, body: change.body, throwOnError: true })).data.data;
    },
    onSuccess: (now) => onOutcome({ done: stayChangedText(booking, now), refusal: null }),
    onError: (failure) => {
      const over = stayOverText(failure);
      if (over) onOutcome({ done: null, refusal: over });
    },
    // Also after a refusal: the rooms and dates it was made from were old.
    onSettled: () => queryClient.invalidateQueries(),
  });
  return {
    send: (sent: SentStayChange) => mutate(sent),
    clear: reset,
    pending: isPending,
    error,
    sent: variables ?? null,
    unanswered: error !== null && isUnanswered(error),
  };
}

/**
 * Closes a booking as cancelled or a no-show (EPIC-06/D10). `onOutcome` is
 * for when it is over: done, or someone else was first. Any other refusal is
 * `refusal`, for the form.
 */
export function useCloseBooking(
  booking: BookingWithContact,
  onOutcome: (outcome: QueueOutcome) => void,
) {
  const { act, clear, pending, refusal, error } = useQueueAction<Ending, BookingWithContact>({
    name: booking.guest.fullName,
    send: async (ending, headers) => {
      const request = { path: { id: booking.id }, headers, throwOnError: true } as const;
      try {
        return await sendStep(
          ending.kind === "cancelled"
            ? cancelBooking({ ...request, body: ending.body })
            : markBookingNoShow(request),
        );
      } catch (failure) {
        const late = lateText(failure);
        if (late) onOutcome({ done: null, refusal: late });
        throw failure;
      }
    },
    doneText: (ending) => closedText(booking, ending),
    refusalOf: (failure) => closingRefusalOf(failure, booking),
    queryKey: EVERYTHING,
    onOutcome,
  });
  return {
    send: act,
    clear,
    pending: pending !== null,
    refusal,
    /** No answer came: only the very same request may be sent again. */
    unanswered: error !== null && isUnanswered(error),
  };
}

// ── What a booking's page says of the check-in that did not follow ────────

const noticeKey = (id: string, staffId: string) => ["check-in-notice", id, staffId] as const;

/** Leaves a word for the booking's own page, for this person and this browser only. */
export function useLeaveNotice(staffId: string) {
  const queryClient = useQueryClient();
  return (id: string, text: string) =>
    queryClient.setQueryData<string>(noticeKey(id, staffId), text);
}

export function useNotice(id: string, staffId: string): string | null {
  const { data } = useQuery<string>({
    queryKey: noticeKey(id, staffId),
    queryFn: skipToken,
    staleTime: Infinity,
  });
  return data ?? null;
}
