"use client";

import type { Folio, FolioLine } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import type { RefObject } from "react";
import type { VenueClock } from "@/shared/venue-clock";
import { canReverse, postedByText } from "../view-models/folio";

interface FolioLinesProps {
  folio: Folio;
  clock: VenueClock;
  /** The balance, for the focus once a sheet's button is gone. */
  due?: RefObject<HTMLParagraphElement | null>;
  /** Only where a line can be reversed. */
  onReverse?: (lineId: string) => void;
}

/** A folio's lines in the order posted, and the balance due (EPIC-06/D16). */
export function FolioLines({ folio, clock, due, onReverse }: FolioLinesProps) {
  return (
    <>
      <ol aria-label="Folio lines" className="flex flex-col divide-y border-y">
        {folio.lines.map((line) => (
          <Line
            key={line.id}
            line={line}
            clock={clock}
            {...(onReverse && canReverse(folio, line) && { onReverse: () => onReverse(line.id) })}
          />
        ))}
      </ol>
      <p
        ref={due}
        tabIndex={-1}
        className="flex items-baseline justify-between gap-3 font-bold outline-none"
      >
        <span>Balance due</span> <Money amount={santim(folio.balance)} className="text-xl" />
      </p>
    </>
  );
}

interface LineProps {
  line: FolioLine;
  clock: VenueClock;
  /** Only for a line that can be reversed. */
  onReverse?: () => void;
}

function Line({ line, clock, onReverse }: LineProps) {
  const { description, amount, postedAt, reason, reversed } = line;
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 font-semibold break-words">
          {description} {reversed && <Badge tone="trouble">Reversed</Badge>}
        </span>{" "}
        <Money amount={santim(amount)} className={cn(reversed && "text-muted-foreground")} />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-sm break-words text-muted-foreground">
          <p>
            {clock.date(postedAt)}, {clock.time(postedAt)} · {postedByText(line)}
          </p>
          {reason && <p>Reason: {reason}</p>}
        </div>
        {onReverse && (
          <Button type="button" variant="outline" size="sm" onClick={onReverse}>
            Reverse <span className="sr-only">{description}</span>
          </Button>
        )}
      </div>
    </li>
  );
}
