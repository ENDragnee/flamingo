"use client";

import type { Station, Ticket } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { waitedFor } from "@/shared/waited";
import { useStationQueue } from "../hooks/use-station-queue";
import { canServe, isLate, itemsText } from "../view-models/tickets";
import { TicketCard } from "./ticket-card.client";

type Stage = "queued" | "ready";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface TicketQueueProps {
  station: Station;
  /** The signed-in person, who may serve their own tabs at the bar. */
  staffId: string;
}

/**
 * A station's tickets (FEATURE-0305): those to prepare, oldest first, with
 * those that have waited too long highlighted; those ready for pickup; and
 * those served in the last two hours.
 */
export function TicketQueue({ station, staffId }: TicketQueueProps) {
  const { queue, error } = useStationQueue(station);
  const [outcome, setOutcome] = useState<QueueOutcome & { stage: Stage }>({
    ...NOTHING_YET,
    stage: "queued",
  });
  const now = useNow();

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the tickets. Reload the page to try again.
      </p>
    );
  }
  if (!queue) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }

  const { queued, ready, served, lateTicketMinutes } = queue;
  const section = (stage: Stage) => ({
    now,
    staffId,
    outcome: outcome.stage === stage ? outcome : NOTHING_YET,
    onOutcome: (said: QueueOutcome) => setOutcome({ ...said, stage }),
  });
  return (
    <div className="flex flex-col gap-6">
      <TicketSection
        title="To prepare"
        tickets={queued}
        empty="No tickets to prepare."
        lateTicketMinutes={lateTicketMinutes}
        {...section("queued")}
      />
      <TicketSection
        title="Ready for pickup"
        tickets={ready}
        empty="No tickets are waiting for pickup."
        {...section("ready")}
      />
      {served.length > 0 && <ServedTickets tickets={served} now={now} />}
    </div>
  );
}

interface TicketSectionProps {
  title: string;
  tickets: readonly Ticket[];
  empty: string;
  now: number;
  staffId: string;
  /** Given where a ticket can be late: only while it is still to prepare. */
  lateTicketMinutes?: number;
  /** Said above the list the ticket was in: its own card has moved or gone. */
  outcome: QueueOutcome;
  onOutcome: (outcome: QueueOutcome) => void;
}

/** One stage of the queue: its cards, two to a row on a tablet. */
function TicketSection({
  title,
  tickets,
  empty,
  now,
  staffId,
  lateTicketMinutes = Infinity,
  outcome,
  onOutcome,
}: TicketSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-lg font-bold">
          {title}
        </h2>
        {tickets.length > 0 && <Badge>{tickets.length}</Badge>}
      </header>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {tickets.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ol
          aria-labelledby={headingId}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-4"
        >
          {tickets.map((ticket) => (
            <li key={ticket.id} className="min-w-0">
              <TicketCard
                ticket={ticket}
                now={now}
                late={isLate(ticket, now, lateTicketMinutes)}
                servable={canServe(ticket, staffId)}
                onOutcome={onOutcome}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** What was served in the last two hours, newest first: a line each, nothing left to do. */
function ServedTickets({ tickets, now }: { tickets: readonly Ticket[]; now: number }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="rounded-lg border bg-card p-5">
      <h2 id={headingId} className="text-lg font-bold">
        Served in the last two hours
      </h2>
      <ul aria-labelledby={headingId} className="divide-y">
        {tickets.map((ticket) => (
          <li key={ticket.id} className="flex items-baseline gap-3 py-2">
            <span className="min-w-0 flex-1 break-words">
              <b>{ticket.label}</b> · {ticket.bill.label}
              <span className="block text-sm text-muted-foreground">{itemsText(ticket)}</span>
            </span>
            {ticket.servedAt && (
              <span className="shrink-0 text-sm text-muted-foreground">
                {waitedFor(ticket.servedAt, now)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
