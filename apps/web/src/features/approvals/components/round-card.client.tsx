"use client";

import type { ApprovalQueueEntry } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { lineName } from "@/shared/serves";
import { waitedFor } from "@/shared/waited";
import { useDecision } from "../hooks/use-approvals";
import { destination, roundName } from "../view-models/approvals";
import { RejectForm } from "./reject-form.client";

interface RoundCardProps {
  entry: ApprovalQueueEntry;
  now: number;
  onOutcome: (outcome: QueueOutcome) => void;
}

/** One round: whose it is, what is in it, and the two decisions. */
export function RoundCard({ entry, now, onOutcome }: RoundCardProps) {
  const { round, bill, owner } = entry;
  const { decide, clear, pending, refusal } = useDecision(entry, onOutcome);
  const [rejecting, setRejecting] = useState(false);
  const rejectButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  // Every card has the same two buttons, so their names say which round.
  const which = <span className="sr-only">{roundName(entry)}</span>;

  return (
    <article
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-t-4 border-t-role-cashier bg-card p-4"
    >
      <header>
        <div className="flex items-baseline justify-between gap-3">
          <h3 id={titleId} className="min-w-0 text-lg font-bold break-words">
            {bill.label}
          </h3>
          <span className="shrink-0 text-sm text-muted-foreground">
            Bill #{bill.number} · Round {round.seq}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          {owner.name}
          {round.sentAt && <> · {waitedFor(round.sentAt, now)}</>}
        </p>
      </header>
      <ul className="flex flex-col gap-1.5">
        {round.items.map((line) => (
          <li key={line.id} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">
              <b>{line.quantity}×</b> {lineName(line)}
              {line.note && (
                <span className="block text-sm text-muted-foreground">{line.note}</span>
              )}
            </span>
            <Money
              amount={santim(line.unitPrice * line.quantity)}
              className="text-muted-foreground"
            />
          </li>
        ))}
      </ul>
      <div className="border-t pt-3">
        <p className="flex items-baseline justify-between gap-3">
          <span>Subtotal</span>
          <Money amount={santim(round.subtotal)} className="text-lg font-bold" />
        </p>
        <p className="text-sm text-muted-foreground">Goes to {destination(round.items)}.</p>
      </div>
      {rejecting ? (
        <RejectForm
          pending={pending === "reject"}
          refusedNote={refusal?.fields["note"]}
          onEdit={clear}
          onReject={(body) => decide({ kind: "reject", body })}
          onCancel={() => {
            clear();
            // Back to the button that opened the form, which is drawn again.
            flushSync(() => setRejecting(false));
            rejectButton.current?.focus();
          }}
        />
      ) : (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            ref={rejectButton}
            aria-disabled={pending !== null}
            onClick={() => {
              if (pending) return;
              clear();
              setRejecting(true);
            }}
          >
            Reject {which}
          </Button>
          <Button
            type="button"
            variant="ready"
            className="flex-1"
            // Not `disabled`, which would drop the keyboard's focus.
            aria-disabled={pending !== null}
            onClick={() => {
              if (!pending) decide({ kind: "approve" });
            }}
          >
            {pending === "approve" ? "Approving…" : "Approve"} {which}
          </Button>
        </div>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal && !refusal.fields["note"] ? refusal.message : null}
      </p>
    </article>
  );
}
