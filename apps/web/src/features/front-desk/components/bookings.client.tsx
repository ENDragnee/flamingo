"use client";

import type { BookingListEntry, BookingListView } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Chips } from "@/shared/chips.client";
import { stayText } from "@/shared/inn-words";
import { partyText } from "@/shared/reservation-words";
import { useBookings, useSettled } from "../hooks/use-bookings";
import { BOOKING_STATUS, markOf, placeText, VIEWS } from "../view-models/bookings";
import { NewBooking } from "./new-booking.client";

/**
 * The Bookings lists (FEATURE-0608, task 8.4; EPIC-06/D21), after v4's: the
 * arrivals, guests in house, departures, bookings coming up and past ones,
 * searched by the API. Each row opens its booking.
 */
export function Bookings({ staffId }: { staffId: string }) {
  const [view, setView] = useState<BookingListView>("arrivals");
  const [typed, setTyped] = useState("");
  const search = useSettled(typed.trim());
  const { bookings, error, hasMore, loadMore, loadingMore, moreFailed } = useBookings(
    view,
    search,
    staffId,
  );
  const { label, empty } = VIEWS.find((one) => one.view === view)!;

  // "Load more" may go once pressed, so the focus moves to the first row it brought.
  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const count = bookings?.length ?? 0;
  useEffect(() => {
    if (moreFailed) focusAt.current = null;
    const at = focusAt.current;
    if (at === null || count <= at) return;
    focusAt.current = null;
    list.current?.children[at]?.querySelector("a")?.focus();
  }, [count, moreFailed]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Chips
          legend="Which bookings"
          options={VIEWS.map((one) => ({ value: one.view, label: one.label }))}
          selected={view}
          onSelect={(next) => {
            focusAt.current = null;
            setView(next);
          }}
        />
        <NewBooking staffId={staffId} />
      </div>
      <Input
        type="search"
        aria-label="Search these bookings"
        placeholder="Guest, phone or room number"
        autoComplete="off"
        maxLength={100}
        className="sm:w-96"
        value={typed}
        onChange={(event) => {
          focusAt.current = null;
          setTyped(event.target.value);
        }}
      />
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          Couldn&apos;t load the bookings. Reload the page to try again.
        </p>
      ) : !bookings ? (
        <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
      ) : bookings.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {search ? `Nothing in ${label} matches “${search}”.` : empty}
        </p>
      ) : (
        <ul ref={list} aria-label={label} className="divide-y rounded-lg border bg-card">
          {bookings.map((booking) => (
            <BookingRow key={booking.id} booking={booking} />
          ))}
        </ul>
      )}
      {moreFailed && !loadingMore && (
        <p role="alert" className="font-medium text-destructive">
          Couldn&apos;t load more bookings. Try again.
        </p>
      )}
      {hasMore && (
        <Button
          type="button"
          variant="outline"
          className="self-center"
          disabled={loadingMore}
          onClick={() => {
            focusAt.current = count;
            loadMore();
          }}
        >
          {loadingMore ? "Loading…" : "Load more"}
        </Button>
      )}
    </div>
  );
}

/** Columns on a tablet, stacked on a phone. */
function BookingRow({ booking }: { booking: BookingListEntry }) {
  const { id, guestName, phone, guests, room, roomType, balance } = booking;
  const status = BOOKING_STATUS[booking.status];
  const mark = markOf(booking);
  return (
    <li>
      <Link
        href={`/bookings/${id}`}
        className="grid gap-x-3 gap-y-2 p-4 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_8.5rem]"
      >
        <span className="min-w-0 break-words">
          <b>{guestName}</b>, {partyText(guests)}
          <span className="block text-sm text-muted-foreground">{phone}</span>
        </span>
        <span className="min-w-0 break-words">
          <b>{placeText(booking)}</b>
          {room && <span className="text-sm text-muted-foreground"> {roomType.name}</span>}
          <span className="block text-sm text-muted-foreground">{stayText(booking)}</span>
        </span>
        <span className="flex flex-wrap content-start items-start gap-1.5">
          <Badge tone={status.tone}>{status.label}</Badge>
          {mark && <Badge tone={mark.tone}>{mark.label}</Badge>}
        </span>
        <span className="sm:text-right">
          {balance !== null && (
            <>
              <span className="text-sm text-muted-foreground sm:block">Balance</span>{" "}
              <Money amount={santim(balance)} />
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
