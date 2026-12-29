"use client";

import type { Station, Ticket } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useId } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { lineName } from "@/shared/serves";
import { waitedFor } from "@/shared/waited";
import { useTicketAction } from "../hooks/use-station-queue";

const STATION_EDGE: Record<Station, string> = {
  bar: "border-t-role-bar",
  kitchen: "border-t-role-kitchen",
};

interface TicketCardProps {
  ticket: Ticket;
  now: number;
  /** Waited longer than the venue allows: marked in words as well as colour. */
  late: boolean;
  /** The signed-in person may hand it over at the counter. */
  servable: boolean;
  onOutcome: (outcome: QueueOutcome) => void;
}

/**
 * A ticket to prepare or to pick up: its number, whose it is, how long it has
 * waited, what is on it, and what the station can do with it.
 */
export function TicketCard({ ticket, now, late, servable, onOutcome }: TicketCardProps) {
  const { label, station, bill, owner, items, approvedAt, readyAt } = ticket;
  const { act, pending, refusal } = useTicketAction(ticket, onOutcome);
  const titleId = useId();
  const queued = ticket.status === "queued";
  // Every card has the same buttons, so their names say which ticket.
  const which = <span className="sr-only">{label}</span>;
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-t-4 bg-card p-4",
        late ? "border-destructive bg-destructive-soft" : STATION_EDGE[station],
      )}
    >
      <header>
        <div className="flex items-center justify-between gap-3">
          <h3 id={titleId} className="text-lg font-bold">
            {label}
          </h3>
          {late && (
            <Badge tone="trouble" className="border border-destructive">
              Late
            </Badge>
          )}
        </div>
        <p className="font-semibold break-words">{bill.label}</p>
        <p className="text-sm text-muted-foreground">
          {owner.name} ·{" "}
          <span className={cn(late && "font-semibold text-destructive")}>
            {queued || !readyAt ? waitedFor(approvedAt, now) : `ready ${waitedFor(readyAt, now)}`}
          </span>
        </p>
      </header>
      <ul className="flex flex-col gap-1.5 text-lg">
        {items.map((line, index) => (
          // A ticket's lines never change, and carry no id of their own.
          <li key={index} className="min-w-0 break-words">
            <b>{line.quantity}×</b> {lineName(line)}
            {line.note && <span className="block text-base font-semibold">{line.note}</span>}
          </li>
        ))}
      </ul>
      {(queued || servable) && (
        <div className="flex gap-2">
          {queued && (
            <Button
              type="button"
              variant={servable ? "outline" : "ready"}
              className="flex-1"
              // Not `disabled`, which would drop the keyboard's focus.
              aria-disabled={pending !== null}
              onClick={() => {
                if (!pending) act("ready");
              }}
            >
              {pending === "ready" ? "Marking ready…" : "Ready"} {which}
            </Button>
          )}
          {servable && (
            <Button
              type="button"
              variant="ready"
              className="flex-1"
              aria-disabled={pending !== null}
              onClick={() => {
                if (!pending) act("serve");
              }}
            >
              {pending === "serve" ? "Serving…" : "Serve"} {which}
            </Button>
          )}
        </div>
      )}
      {!queued && !servable && (
        <p className="text-sm text-muted-foreground">Waiting for {owner.name} to pick up.</p>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal?.message}
      </p>
    </article>
  );
}
