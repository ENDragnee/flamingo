"use client";

import type { Round } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, type ReactNode } from "react";
import { rejectReasonText } from "@/shared/reject-reasons";
import { RoundLines } from "@/shared/round-lines";
import { waitedFor } from "@/shared/waited";
import { linesOn, roundStatus, TICKET_STATUS } from "../view-models/bills";

/** Why the cashier sent a round back: the reason, and the note when there is one. */
export function Rejection({ round }: { round: Round }) {
  if (!round.rejectReason) return null;
  return (
    <p className="rounded-md bg-destructive-soft px-3 py-2 break-words text-destructive">
      <b>{rejectReasonText(round.rejectReason)}</b>
      {round.rejectNote && <span className="block">{round.rejectNote}</span>}
    </p>
  );
}

interface RoundCardProps {
  round: Round;
  now: number;
  /** What its owner may do with it. */
  children?: ReactNode;
}

/** A round as it is: its status, what is in it by ticket, and why it came back when it did. */
export function RoundCard({ round, now, children }: RoundCardProps) {
  const { seq, status, sentAt, items, tickets, subtotal } = round;
  const titleId = useId();
  const { label, tone } = roundStatus(round);
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-3 rounded-lg border bg-card p-4",
        status === "rejected" && "border-destructive",
      )}
    >
      <header>
        <div className="flex items-center justify-between gap-3">
          <h4 id={titleId} className="font-bold">
            Round {seq}
          </h4>
          <Badge tone={tone}>{label}</Badge>
        </div>
        {status !== "draft" && sentAt && (
          <p className="text-sm text-muted-foreground">Sent {waitedFor(sentAt, now)}</p>
        )}
      </header>
      {status === "rejected" && <Rejection round={round} />}
      {tickets.length === 0 ? (
        <RoundLines items={items} />
      ) : (
        <ul aria-label={`Tickets of round ${seq}`} className="flex flex-col gap-3">
          {tickets.map((ticket) => (
            <li key={ticket.id} className="flex flex-col gap-1.5">
              <p className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-muted-foreground">{ticket.label}</span>
                <Badge tone={TICKET_STATUS[ticket.status].tone}>
                  {TICKET_STATUS[ticket.status].label}
                </Badge>
              </p>
              <RoundLines items={linesOn(round, ticket)} />
            </li>
          ))}
        </ul>
      )}
      <p className="flex items-baseline justify-between gap-3 border-t pt-3">
        <span>Subtotal</span>
        <Money amount={santim(subtotal)} className="font-bold" />
      </p>
      {children}
    </article>
  );
}
