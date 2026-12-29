"use client";

import { Badge } from "@waldo/ui/components/badge";
import { useId, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { useApprovalQueue } from "../hooks/use-approvals";
import { RoundCard } from "./round-card.client";

/**
 * Every round waiting for the cashier, oldest first (FEATURE-0304, task 4.5).
 * No station sees a round before it is approved here (EPIC-03/D5).
 */
export function Approvals() {
  const { queue, error } = useApprovalQueue();
  const [outcome, setOutcome] = useState<QueueOutcome>({ done: null, refusal: null });
  const now = useNow();
  const headingId = useId();

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the rounds waiting for approval. Reload the page to try again.
      </p>
    );
  }
  if (!queue) {
    return <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-lg font-bold">
          Waiting for approval
        </h2>
        {queue.length > 0 && <Badge tone="waiting">{queue.length} waiting</Badge>}
      </header>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {queue.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No rounds are waiting for approval.
        </p>
      ) : (
        <ol
          aria-labelledby={headingId}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-4"
        >
          {queue.map((entry) => (
            // A round sent again after an edit has a new version: a new card.
            <li key={`${entry.round.id}:${entry.round.version}`} className="min-w-0">
              <RoundCard entry={entry} now={now} onOutcome={setOutcome} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
