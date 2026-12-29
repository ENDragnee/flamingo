"use client";

import type { Station } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId } from "react";
import { useNow } from "@/shared/use-now.client";
import { useStationQueue } from "../hooks/use-station-queue";
import { isLate } from "../view-models/tickets";
import { TicketCard } from "./ticket-card";

/**
 * The approved tickets a station still has to prepare, oldest first, with
 * those that have waited too long highlighted (FEATURE-0305, task 5.5).
 */
export function TicketQueue({ station }: { station: Station }) {
  const { queue, error } = useStationQueue(station);
  const now = useNow();
  const headingId = useId();

  if (error) {
    return (
      <p role="alert" className="mt-4 rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the tickets. Reload the page to try again.
      </p>
    );
  }
  if (!queue) {
    return <div aria-hidden="true" className="mt-4 h-48 animate-pulse rounded-lg bg-secondary" />;
  }

  const { queued, lateTicketMinutes } = queue;
  return (
    <section aria-labelledby={headingId} className="mt-4 flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-lg font-bold">
          To prepare
        </h2>
        {queued.length > 0 && <Badge>{queued.length}</Badge>}
      </header>
      {queued.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No tickets to prepare.
        </p>
      ) : (
        <ol
          aria-labelledby={headingId}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-4"
        >
          {queued.map((ticket) => (
            <li key={ticket.id} className="min-w-0">
              <TicketCard ticket={ticket} now={now} late={isLate(ticket, now, lateTicketMinutes)} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
