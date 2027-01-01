"use client";

import { useQuery } from "@tanstack/react-query";
import {
  confirmLoungeRequest,
  confirmRoomRequest,
  declineRequest,
  getRequest,
  getRequestQueryKey,
  listBookings,
  listBookingsQueryKey,
  listReservations,
  listReservationsQueryKey,
  type BookingListEntry,
  type BookingRequest,
  type ConfirmLoungeRequest,
  type ConfirmRoomRequest,
  type DeclineRequest,
  type RequestKind,
  type Reservation,
} from "@waldo/api-client";
import { isUnanswered } from "@/shared/api-refusal";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import { decisionRefusalOf } from "../view-models/deciding";
import { isRefused, readProblem } from "../view-models/requests";

/** An answer such as "You can't" stays the same. */
const retry = (failures: number, failure: Error) => isUnanswered(failure) && failures < 2;

/**
 * One request as it is now, live like every list, while `enabled`. It holds
 * the guest's phone, so it is cached under the person's id (ARCH-007 §15).
 */
export function useRequest(id: string, staffId: string, enabled: boolean) {
  const { data, error, isFetchedAfterMount, refetch } = useQuery({
    queryKey: [...getRequestQueryKey({ path: { id } }), staffId],
    queryFn: async ({ signal }) =>
      (await getRequest({ path: { id }, signal, throwOnError: true })).data.data,
    enabled,
    staleTime: 0,
    retry,
  });
  const failed = error !== null && (!data || isRefused(error));
  return {
    /** Read since this opened, so its version is not an old answer's. */
    request: isFetchedAfterMount && !failed ? data : undefined,
    problem: failed ? readProblem(error, "Couldn't load the request.") : null,
    retry: () => void refetch(),
  };
}

/** One decision on a request, with the version it was made from (EPIC-08/D11 to D13). */
export type Decision =
  | { to: "booking"; body: ConfirmRoomRequest }
  | { to: "reservation"; body: ConfirmLoungeRequest }
  | { to: "decline"; body: DeclineRequest };

/** Confirms or declines a request. A refusal is the sheet's to say, with what was entered. */
export function useDecision(
  { id, kind, guestName }: BookingRequest,
  onDone: (request: BookingRequest) => void,
) {
  return useSheetAction<Decision, BookingRequest>({
    name: guestName,
    send: ({ to, body }, headers) => {
      const request = { path: { id }, headers, throwOnError: true } as const;
      switch (to) {
        case "booking":
          return sendStep(confirmRoomRequest({ ...request, body }));
        case "reservation":
          return sendStep(confirmLoungeRequest({ ...request, body }));
        case "decline":
          return sendStep(declineRequest({ ...request, body }));
      }
    },
    refusalOf: (error) => decisionRefusalOf(error, kind),
    // Every list: a booking or reservation may be new, and the request leaves the open ones.
    queryKey: [],
    // What became of it is said through `onDone`, and a refusal through `error`.
    doneText: () => "",
    onOutcome: () => undefined,
    onDone,
    networkMode: "always",
  });
}
export type Deciding = ReturnType<typeof useDecision>;

/** What may be linked, or why it could not be read. */
interface Found<T> {
  found: T[] | undefined;
  problem: string | null;
  retry: () => void;
}

/** The inn's bookings that have not ended and match `search` (EPIC-08/D12); none without one. */
export function useBookingsToLink(search: string, staffId: string): Found<BookingListEntry> {
  const { data, error, refetch } = useQuery({
    queryKey: [...listBookingsQueryKey({ query: { q: search } }), "to-link", staffId],
    queryFn: async ({ signal }) => {
      const lists = await Promise.all(
        (["arrivals", "in_house", "upcoming"] as const).map((view) =>
          listBookings({ query: { view, q: search }, signal, throwOnError: true }),
        ),
      );
      return once(lists.flatMap(({ data: answer }) => answer.data.bookings));
    },
    enabled: search !== "",
    staleTime: 0,
    retry,
  });
  return {
    found: search ? data : [],
    problem: !data && error ? problemOf(error, "room", "Couldn't load the bookings.") : null,
    retry: () => void refetch(),
  };
}

/** The lounge's Today and Coming up lists (EPIC-08/D12). */
export function useReservationsToLink(staffId: string): Found<Reservation> {
  const { data, error, refetch } = useQuery({
    queryKey: [...listReservationsQueryKey(), "to-link", staffId],
    queryFn: async ({ signal }) => {
      const lists = await Promise.all(
        (["today", "upcoming"] as const).map((view) =>
          listReservations({ query: { view }, signal, throwOnError: true }),
        ),
      );
      return once(lists.flatMap(({ data: answer }) => answer.data.reservations));
    },
    staleTime: 0,
    retry,
  });
  return {
    found: data,
    problem: !data && error ? problemOf(error, "lounge", "Couldn't load the reservations.") : null,
    retry: () => void refetch(),
  };
}

const problemOf = (error: unknown, kind: RequestKind, otherwise: string) =>
  isRefused(error) ? decisionRefusalOf(error, kind).message : readProblem(error, otherwise);

/** One that changed lists between the two reads would be there twice. */
const once = <T extends { id: string }>(rows: readonly T[]): T[] => [
  ...new Map(rows.map((row) => [row.id, row])).values(),
];
