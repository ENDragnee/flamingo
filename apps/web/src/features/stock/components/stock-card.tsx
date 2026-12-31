import type { StockItem, StockItemList } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId } from "react";
import { amountText, lossText, markOf, packsText, usageText } from "../view-models/stock";

/** One stock item: what is on hand, whether it runs low, and what the day used of it. */
export function StockCard({ item, day }: { item: StockItem; day: StockItemList["day"] }) {
  const titleId = useId();
  const mark = markOf(item);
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
      {(loss || usage) && (
        <div className="mt-auto text-sm text-muted-foreground">
          {loss && <p>{loss}</p>}
          {usage && <p>{usage}</p>}
        </div>
      )}
    </article>
  );
}
