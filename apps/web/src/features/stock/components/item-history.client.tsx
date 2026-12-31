"use client";

import type { StockMovement, StockUnit } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { useState } from "react";
import { Chips } from "@/shared/chips.client";
import { LoadMore, useFocusOnMore } from "@/shared/load-more.client";
import type { VenueClock } from "@/shared/venue-clock";
import { useStockHistory } from "../hooks/use-stock-item";
import {
  HISTORY_FILTERS,
  historyEmptyText,
  KIND_LABEL,
  type HistoryFilter,
} from "../view-models/history";
import { amountText, signedText } from "../view-models/stock";

interface ItemHistoryProps {
  itemId: string;
  unit: StockUnit;
  clock: VenueClock;
}

/** What went in and out of a stock item, newest first, with the amount on hand after each (EPIC-09/D14). */
export function ItemHistory({ itemId, unit, clock }: ItemHistoryProps) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const { movements, refusal, retry, hasMore, loadMore, loadingMore, moreRefusal } =
    useStockHistory(itemId, filter);
  const more = useFocusOnMore(movements?.length ?? 0, moreRefusal);
  return (
    <section aria-label="History" className="flex flex-col gap-3 border-t pt-4">
      <h3 className="font-bold">History</h3>
      <Chips
        legend="What to show of the history"
        options={HISTORY_FILTERS}
        selected={filter}
        onSelect={(value) => {
          more.forget();
          setFilter(value);
        }}
      />
      {refusal ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="font-medium text-destructive">
            {refusal}
          </p>
          <Button type="button" variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : !movements ? (
        <div aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-secondary" />
      ) : movements.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
          {historyEmptyText(filter)}
        </p>
      ) : (
        <ol ref={more.list} aria-label="Movements" className="divide-y rounded-lg border">
          {movements.map((movement) => (
            <MovementRow key={movement.id} movement={movement} unit={unit} clock={clock} />
          ))}
        </ol>
      )}
      <LoadMore
        hasMore={hasMore}
        loading={loadingMore}
        refusal={moreRefusal}
        onLoad={() => {
          more.expect();
          loadMore();
        }}
      />
    </section>
  );
}

interface MovementRowProps {
  movement: StockMovement;
  unit: StockUnit;
  clock: VenueClock;
}

function MovementRow({ movement, unit, clock }: MovementRowProps) {
  const { at, kind, quantity, balanceAfter, reason, ticket, actor } = movement;
  return (
    <li
      // "Load more" moves the focus to the first row it brought.
      tabIndex={-1}
      className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3.5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="min-w-0 break-words">
        <p className="font-semibold">
          {KIND_LABEL[kind]}
          {ticket && `, ticket ${ticket.label}`}
        </p>
        {reason && <p>{reason}</p>}
        <p className="text-sm text-muted-foreground">
          <time dateTime={at}>
            {clock.date(at)}, {clock.time(at)}
          </time>{" "}
          · {actor.name}
        </p>
      </div>
      <div className="text-right">
        <p className="font-semibold">{signedText(quantity, unit)}</p>
        <p className="text-sm text-muted-foreground">{amountText(balanceAfter, unit)} after</p>
      </div>
    </li>
  );
}
