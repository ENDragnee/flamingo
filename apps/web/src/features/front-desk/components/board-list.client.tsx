"use client";

import type { BoardBooking } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import Link from "next/link";
import { useId } from "react";
import { stayText } from "@/shared/inn-words";
import { markOf, placeText } from "../view-models/bookings";

interface BoardListProps {
  title: string;
  bookings: readonly BoardBooking[];
  empty: string;
  opensBookings: boolean;
}

/** Today's arrivals or departures, beside the tiles, in the server's order. */
export function BoardList({ title, bookings, empty, opensBookings }: BoardListProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="rounded-lg border bg-card">
      <h2 id={headingId} className="border-b px-3 py-2.5 font-bold">
        {title}
      </h2>
      {bookings.length === 0 ? (
        <p className="p-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul aria-label={title} className="divide-y">
          {bookings.map((booking) => (
            <li key={booking.id}>
              {opensBookings ? (
                <Link
                  href={`/bookings/${booking.id}`}
                  className="block px-3 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Row booking={booking} />
                </Link>
              ) : (
                <div className="px-3 py-2.5">
                  <Row booking={booking} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ booking }: { booking: BoardBooking }) {
  const mark = markOf(booking);
  return (
    <>
      <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <b className="min-w-0 break-words">{booking.guestName}</b>{" "}
        {mark && <Badge tone={mark.tone}>{mark.label}</Badge>}
      </span>
      <span className="block text-sm break-words">{placeText(booking)}</span>
      <span className="block text-sm text-muted-foreground">{stayText(booking)}</span>
    </>
  );
}
