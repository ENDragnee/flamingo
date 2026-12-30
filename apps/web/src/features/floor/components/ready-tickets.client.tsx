"use client";

import type { Bill, Round, RoundTicket } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useLayoutEffect, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { lineName } from "@/shared/serves";
import { useNow } from "@/shared/use-now.client";
import { waitedFor } from "@/shared/waited";
import { useServeTicket } from "../hooks/use-bill";
import { linesOn, readyTickets } from "../view-models/bills";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * What is ready to carry to the guest, above the menu: on a phone the rounds
 * are below it. For the bill's owner, also once the bill is paid.
 */
export function ReadyTickets({ bill }: { bill: Bill }) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const now = useNow();
  const headingId = useId();
  const ready = readyTickets(bill);
  const quiet = ready.length === 0 && !outcome.done && !outcome.refusal;

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  return (
    // With nothing to say it takes no room, and stays for what it says next.
    <div className={cn("flex flex-col gap-3", quiet && "-mb-4")}>
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {ready.length > 0 && (
        <section aria-labelledby={headingId} className="flex flex-col gap-3">
          <h3 id={headingId} className="text-lg font-bold">
            Ready to serve
          </h3>
          <ul
            aria-labelledby={headingId}
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-3"
          >
            {ready.map(({ round, ticket }) => (
              <li key={ticket.id} className="min-w-0">
                <ReadyTicket
                  billId={bill.id}
                  round={round}
                  ticket={ticket}
                  now={now}
                  onOutcome={setOutcome}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

interface ReadyTicketProps {
  billId: string;
  round: Round;
  ticket: RoundTicket;
  now: number;
  onOutcome: (outcome: QueueOutcome) => void;
}

function ReadyTicket({ billId, round, ticket, now, onOutcome }: ReadyTicketProps) {
  const { serve, pending, refusal } = useServeTicket(billId, ticket, onOutcome);
  const titleId = useId();
  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-ready bg-card p-4"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h4 id={titleId} className="font-bold">
          {ticket.label}
        </h4>
        <p className="text-sm text-muted-foreground">
          Round {round.seq}
          {ticket.readyAt && ` · ready ${waitedFor(ticket.readyAt, now)}`}
        </p>
      </header>
      <ul className="flex flex-col gap-1.5">
        {linesOn(round, ticket).map((line) => (
          <li key={line.id} className="min-w-0 break-words">
            <b>{line.quantity}×</b> {lineName(line)}
            {line.note && <span className="block text-sm text-muted-foreground">{line.note}</span>}
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="ready"
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
        onClick={serve}
      >
        {pending ? "Marking served…" : "Mark served"}{" "}
        <span className="sr-only">{ticket.label}</span>
      </Button>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal?.message}
      </p>
    </article>
  );
}
