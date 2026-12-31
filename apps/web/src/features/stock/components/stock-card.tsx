import type { StockItem, StockItemList } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId, type MouseEvent, type ReactNode } from "react";
import type { VenueClock } from "@/shared/venue-clock";
import { itemAddress } from "../hooks/use-item-address";
import {
  amountText,
  cardMark,
  countedText,
  lossText,
  packsText,
  usageText,
} from "../view-models/stock";

interface StockCardProps {
  item: StockItem;
  day: StockItemList["day"];
  clock: VenueClock;
  /** What became of the last thing done with it here. */
  said?: string | undefined;
  /** Its link's id, for the focus to come back to. */
  linkId: string;
  /** Opens the item's sheet. */
  onOpen: () => void;
  /** What the person may do with it. */
  children?: ReactNode;
}

/** A plain tap; with a key held, the browser opens its own tab or window. */
const isPlain = ({ metaKey, ctrlKey, shiftKey, altKey }: MouseEvent) =>
  !(metaKey || ctrlKey || shiftKey || altKey);

/**
 * One stock item: what is on hand, whether it runs low, when it was counted,
 * and what the day used of it. A tap beside its buttons opens its sheet.
 */
export function StockCard({ item, day, clock, said, linkId, onOpen, children }: StockCardProps) {
  const titleId = useId();
  const mark = cardMark(item);
  const packs = packsText(item);
  const loss = lossText(item.lossPercent);
  const usage = usageText(item, day);
  return (
    <article
      aria-labelledby={titleId}
      className="relative flex h-full flex-col gap-2 rounded-lg border bg-card p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="font-bold break-words">
            {/* The link lies over the whole card, under its buttons. */}
            <a
              id={linkId}
              href={itemAddress(item.id)}
              className="underline decoration-1 underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
              onClick={(event) => {
                if (!isPlain(event)) return;
                event.preventDefault();
                onOpen();
              }}
            >
              {item.name}
            </a>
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
      {children && <div className="relative">{children}</div>}
    </article>
  );
}
