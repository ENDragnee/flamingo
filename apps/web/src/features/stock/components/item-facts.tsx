import type { StockItem, StockItemList } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import type { VenueClock } from "@/shared/venue-clock";
import { factsOf } from "../view-models/history";
import { amountText, cardMark, packsText } from "../view-models/stock";

interface ItemFactsProps {
  item: StockItem;
  day: StockItemList["day"];
  clock: VenueClock;
}

/** What is on hand of a stock item, and what is set and known about it. */
export function ItemFacts({ item, day, clock }: ItemFactsProps) {
  const mark = cardMark(item);
  const packs = packsText(item);
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">On hand</p>
          {packs && <p className="text-lg font-bold break-words">{packs}</p>}
          <p className={packs ? "text-muted-foreground" : "text-lg font-bold"}>
            {amountText(item.onHand, item.unit)}
          </p>
        </div>
        {mark && (
          <Badge tone={mark.tone} className="shrink-0">
            {mark.label}
          </Badge>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {factsOf(item, day, clock).map(({ label, value }) => (
          <div key={label} className="min-w-0">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-semibold break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
