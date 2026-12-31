"use client";

import type { Station, StockItem, StockItemList } from "@waldo/api-client";
import { fillStockMessage } from "@waldo/contracts";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Chips } from "@/shared/chips.client";
import { SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import { venueClock } from "@/shared/venue-clock";
import { useArchivedStock, useStock } from "../hooks/use-stock";
import {
  actionsOf,
  categoriesOf,
  dayText,
  emptyText,
  findStock,
  STATIONS,
  stockFilters,
  stockRefusalOf,
  type StockAction,
  type StockFilter,
  type StockRights,
} from "../view-models/stock";
import { AmountSheet } from "./amount-sheet.client";
import { CardActions, RestoreItem } from "./card-actions.client";
import { CountSheet } from "./count-sheet.client";
import { ItemFormSheet } from "./item-form-sheet.client";
import { StockCard } from "./stock-card";

/** The form open over the list, with the item as it was when it was opened. */
type Open = { form: StockAction; item: StockItem } | { form: "add" };

interface StockListProps {
  stations: readonly Station[];
  may: StockRights;
  timeZone: string;
}

/**
 * The stock screen (FEATURE-0908, tasks 8.1 and 8.2; EPIC-09/D22): what the
 * person's station has on hand, low items first, and what they may do with
 * it. Someone who may see both stations switches between them.
 */
export function StockList({ stations, may, timeZone }: StockListProps) {
  const { stock, error } = useStock();
  const [open, setOpen] = useState<Open | null>(null);
  const [station, setStation] = useState<Station>("bar");
  const [chosen, setChosen] = useState<StockFilter>("all");
  const [search, setSearch] = useState("");
  const [archivedShown, setArchivedShown] = useState(false);
  /** What became of the last thing done, and to which item. */
  const [outcome, setOutcome] = useState<{ item: StockItem; done: string } | null>(null);
  /** Where focus goes when a form closes: its button, or what was done once the card has left. */
  const returnTo = useRef<HTMLElement | null>(null);
  const said = useRef<HTMLOutputElement>(null);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);

  // Next keeps this screen when it is left; both are old by then.
  useLayoutEffect(
    () => () => {
      setOpen(null);
      setOutcome(null);
    },
    [],
  );

  const hasSwitch = stations.length > 1;
  const inStation = (items: readonly StockItem[]) =>
    hasSwitch ? items.filter((item) => item.station === station) : items;
  const items = inStation(stock?.items ?? []);
  const filters = stockFilters(items);
  // The chosen category may not be in the other station, or have lost its last item.
  const filter = filters.some(({ value }) => value === chosen) ? chosen : "all";

  const openForm = (next: Open, button: HTMLElement) => {
    returnTo.current = button;
    setOutcome(null);
    setOpen(next);
  };
  const saved = (item: StockItem, done: string) => {
    const stays =
      item.archivedAt === null && findStock(inStation([item]), { filter, search }).length > 0;
    if (!stays) returnTo.current = said.current;
    setOutcome({ item, done });
    setOpen(null);
  };
  const added = (item: StockItem, done: string) => {
    // Nothing chosen before may hide it.
    setStation(item.station);
    setChosen("all");
    setSearch("");
    setArchivedShown(false);
    setOutcome({ item, done });
    setOpen(null);
  };

  const live = open && "item" in open && stock?.items.find(({ id }) => id === open.item.id);
  /** The open form's item as it is now, or as it last was once it has left the list. */
  const itemFor = (form: StockAction) => (open?.form === form ? live || open.item : null);
  const forms = { finalFocus: returnTo, onClose: () => setOpen(null), onSaved: saved };

  const found = findStock(items, { filter, search });
  const saidOnCard = !archivedShown && found.some(({ id }) => id === outcome?.item.id);
  return (
    <>
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          {stockRefusalOf(error)}
        </p>
      ) : !stock ? (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
      ) : (
        <div className="flex flex-col gap-4">
          {/* Of both stations, whichever is shown: it is about switching tracking on for the venue. */}
          {stock.neverCounted > 0 && (
            <p className="rounded-lg bg-waiting-soft p-4 font-semibold text-waiting">
              {fillStockMessage("neverCounted", { n: stock.neverCounted })}
            </p>
          )}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {hasSwitch && (
                <Chips
                  legend="Station"
                  options={STATIONS}
                  selected={station}
                  onSelect={setStation}
                />
              )}
              {may.manages && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    aria-pressed={archivedShown}
                    className="aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                    onClick={() => {
                      setOutcome(null);
                      setArchivedShown(!archivedShown);
                    }}
                  >
                    Archived items
                  </Button>
                  <Button
                    type="button"
                    className={SETUP_BUTTON_CLASSES}
                    onClick={(event) => openForm({ form: "add" }, event.currentTarget)}
                  >
                    Add item
                  </Button>
                </div>
              )}
            </div>
            <output
              ref={said}
              tabIndex={-1}
              className="block scroll-mt-28 font-semibold break-words text-ready outline-none"
            >
              {outcome && !saidOnCard && `${outcome.item.name}: ${outcome.done}`}
            </output>
          </div>
          <Input
            type="search"
            aria-label="Search the stock"
            placeholder="Search the stock"
            autoComplete="off"
            className="sm:w-96"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          {archivedShown ? (
            <ArchivedItems inStation={inStation} search={search}>
              {(item) => (
                <StockCard item={item} day={null} clock={clock}>
                  <RestoreItem
                    item={item}
                    onSaved={(restored, done) => {
                      setOutcome({ item: restored, done });
                      // Its card leaves this list, and the button with it.
                      said.current?.focus();
                    }}
                  />
                </StockCard>
              )}
            </ArchivedItems>
          ) : (
            <>
              <Chips
                legend="Items to show"
                options={filters}
                selected={filter}
                onSelect={setChosen}
              />
              <p className="text-sm text-muted-foreground">{dayText(stock.day)}</p>
              <Cards
                label="Stock items"
                items={found}
                empty={emptyText(items.length > 0, filter, search)}
              >
                {(item) => (
                  <LiveCard
                    item={item}
                    day={stock.day}
                    clock={clock}
                    said={item.id === outcome?.item.id ? outcome.done : undefined}
                    may={may}
                    onAct={(form, button) => openForm({ form, item }, button)}
                  />
                )}
              </Cards>
            </>
          )}
        </div>
      )}
      {/* Beside the list, so what was typed stays when the list is refused or the card leaves it. */}
      <AmountSheet kind="waste" item={itemFor("waste")} {...forms} />
      <AmountSheet kind="receive" item={itemFor("receive")} {...forms} />
      <CountSheet item={itemFor("count")} {...forms} />
      <ItemFormSheet
        open={open?.form === "add" || open?.form === "edit"}
        item={itemFor("edit")}
        gone={open?.form === "edit" && stock !== undefined && !live}
        station={station}
        categories={categoriesOf(stock?.items ?? [])}
        onAdded={added}
        {...forms}
      />
    </>
  );
}

interface LiveCardProps {
  item: StockItem;
  day: StockItemList["day"];
  clock: ReturnType<typeof venueClock>;
  said: string | undefined;
  may: StockRights;
  onAct: (action: StockAction, button: HTMLElement) => void;
}

const LiveCard = ({ may, onAct, ...card }: LiveCardProps) => (
  <StockCard {...card}>
    <CardActions actions={actionsOf(card.item, may)} onAct={onAct} />
  </StockCard>
);

interface CardsProps {
  label: string;
  items: readonly StockItem[];
  /** Why there are none. */
  empty: string;
  children: (item: StockItem) => ReactNode;
}

function Cards({ label, items, empty, children }: CardsProps) {
  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
        {empty}
      </p>
    );
  }
  return (
    <ul
      aria-label={label}
      className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4"
    >
      {items.map((item) => (
        <li key={item.id} className="min-w-0">
          {children(item)}
        </li>
      ))}
    </ul>
  );
}

interface ArchivedItemsProps {
  inStation: (items: readonly StockItem[]) => readonly StockItem[];
  search: string;
  children: (item: StockItem) => ReactNode;
}

/** The items taken off the stock list, read once they are asked for. */
function ArchivedItems({ inStation, search, children }: ArchivedItemsProps) {
  const { items: archived, error } = useArchivedStock();
  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        {stockRefusalOf(error)}
      </p>
    );
  }
  if (!archived) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }
  const items = inStation(archived);
  return (
    <Cards
      label="Archived stock items"
      items={findStock(items, { filter: "all", search })}
      empty={items.length > 0 ? "Nothing matches that search." : "Nothing is archived here."}
    >
      {children}
    </Cards>
  );
}
