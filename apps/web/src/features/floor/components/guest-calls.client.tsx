"use client";

import type { TableCall } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { useId, useLayoutEffect, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { waitedFor } from "@/shared/waited";
import { useAttend, useCalls, useOpenAttended } from "../hooks/use-calls";
import { waiterText } from "../view-models/tables";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * The guests calling now, oldest first (FEATURE-0306, task 6.6). Every waiter
 * sees every call and may attend any. While there is none it takes no room.
 */
export function GuestCalls({ staffId }: { staffId: string }) {
  const { calls, error } = useCalls();
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const { open, pending } = useOpenAttended(staffId, setOutcome);
  const now = useNow();
  const headingId = useId();
  // Next keeps this screen while a bill is open; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the guest calls. Reload the page to try again.
      </p>
    );
  }
  const waiting = calls ?? [];
  const quiet = waiting.length === 0 && !outcome.done && !outcome.refusal;

  return (
    <section
      aria-labelledby={headingId}
      // Kept in the page while quiet, so what it says next is read out.
      className={quiet ? "sr-only" : "flex flex-col gap-2.5"}
    >
      <header className="flex items-center gap-3">
        <h2 id={headingId} className="text-lg font-bold">
          Guest calls
        </h2>
        {waiting.length > 0 && <Badge tone="waiting">{waiting.length}</Badge>}
      </header>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {waiting.length > 0 && (
        <ol aria-labelledby={headingId} className="flex flex-col gap-2.5">
          {waiting.map((call) => (
            <li key={call.id}>
              <CallCard
                call={call}
                staffId={staffId}
                now={now}
                opening={pending}
                onOutcome={setOutcome}
                onAttended={open}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

interface CallCardProps {
  call: TableCall;
  staffId: string;
  now: number;
  /** The table of a call just attended is being opened. */
  opening: boolean;
  onOutcome: (outcome: QueueOutcome) => void;
  onAttended: (call: TableCall) => void;
}

function CallCard({ call, staffId, now, opening, onOutcome, onAttended }: CallCardProps) {
  const { act, pending, refusal } = useAttend(call, onOutcome, onAttended);
  const busy = pending !== null || opening;
  return (
    <article
      aria-label={call.table.label}
      className="rounded-lg bg-waiting-soft py-2.5 pr-2.5 pl-3.5 text-waiting"
    >
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 break-words">
          <b className="block">
            {call.table.label} · {call.table.sectionName}
          </b>
          <span className="text-sm">
            {waiterText(call, staffId)} · {waitedFor(call.createdAt, now)}
          </span>
        </p>
        <Button
          type="button"
          // Not `disabled`, which would drop the keyboard's focus.
          aria-disabled={busy}
          onClick={() => {
            if (!busy) act("attend");
          }}
        >
          {pending ? "Attending…" : "Attend"} <span className="sr-only">{call.table.label}</span>
        </Button>
      </div>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal?.message}
      </p>
    </article>
  );
}
