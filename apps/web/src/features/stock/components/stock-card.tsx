import type { StockItem, StockItemList } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId, type ReactNode } from "react";
import type { VenueClock } from "@/shared/venue-clock";
import {
  amountText,
  countedText,
  lossText,
  markOf,
  packsText,
  usageText,
} from "../view-models/stock";

interface StockCardProps {
  item: StockItem;
  day: StockItemList["day"];
  clock: VenueClock;
  /** What became of the last thing done with it here. */
  said?: string | undefined;
  /** What the person may do with it. */
  children?: ReactNode;
}

/** One stock item: what is on hand, whether it runs low, when it was counted, and what the day used of it. */
export function StockCard({ item, day, clock, said, children }: StockCardProps) {
  const titleId = useId();
  const mark = item.archivedAt ? ({ label: "Archived", tone: "neutral" } as const) : markOf(item);
  const packs = packsText(item);
  const loss = lossText(item.lossPercent);
  const usage = usageText(item, day);
  return (
    <article
      aria-labelledby={titleId}
      className="flex h-full flex-col gap-2 rounded-lg border bg-card p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="font-bold break-words">
            {item.name}
          </h2>
          {item.category && (
            <p className="text-sm break-words text-muted-foreground">{item.category}</p>
          )}
        </div>
        {mark && (
          <Badge tone={mark.tone} className="shrink-0">
            {mark.label}
          </Badge>
        )}
      </header>
      <div>
        {packs && <p className="text-lg font-bold break-words">{packs}</p>}
        <p className={packs ? "text-muted-foreground" : "text-lg font-bold"}>
          {amountText(item.onHand, item.unit)}
        </p>
      </div>
      <div className="mt-auto text-sm text-muted-foreground">
        {loss && <p>{loss}</p>}
        {usage && <p>{usage}</p>}
        <p>{countedText(item.countedAt, clock)}</p>
      </div>
      <output className="font-semibold text-ready empty:hidden">{said}</output>
      {children}
    </article>
  );
}
