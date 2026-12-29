import type { Station, Ticket } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { cn } from "@waldo/ui/lib/utils";
import { useId } from "react";
import { lineName } from "@/shared/serves";
import { waitedFor } from "@/shared/waited";

const STATION_EDGE: Record<Station, string> = {
  bar: "border-t-role-bar",
  kitchen: "border-t-role-kitchen",
};

interface TicketCardProps {
  ticket: Ticket;
  now: number;
  /** Waited longer than the venue allows: marked in words as well as colour. */
  late: boolean;
}

/** One ticket: its number, whose it is, how long it has waited and what to prepare. */
export function TicketCard({ ticket, now, late }: TicketCardProps) {
  const { label, station, bill, owner, items, approvedAt } = ticket;
  const titleId = useId();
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
            {waitedFor(approvedAt, now)}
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
    </article>
  );
}
