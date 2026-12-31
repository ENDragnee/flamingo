"use client";

import type { Station, StockItemList } from "@waldo/api-client";
import { fillStockMessage } from "@waldo/contracts";
import { Input } from "@waldo/ui/components/input";
import { useState } from "react";
import { Chips } from "@/shared/chips.client";
import { useStock } from "../hooks/use-stock";
import {
  dayText,
  emptyText,
  findStock,
  stockFilters,
  stockRefusalOf,
  type StockFilter,
} from "../view-models/stock";
import { StockCard } from "./stock-card";

const STATIONS: readonly { value: Station; label: string }[] = [
  { value: "bar", label: "Bar" },
  { value: "kitchen", label: "Kitchen" },
];

/**
 * The stock screen (FEATURE-0908, task 8.1; EPIC-09/D22): what the person's
 * station has on hand, low items first. Someone who may see both stations
 * switches between them. It only reads.
 */
export function StockList({ stations }: { stations: readonly Station[] }) {
  const { stock, error } = useStock();

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        {stockRefusalOf(error)}
      </p>
    );
  }
  if (!stock) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }
  return (
    <div className="flex flex-col gap-4">
      {/* Of both stations, whichever is shown: it is about switching tracking on for the venue. */}
      {stock.neverCounted > 0 && (
        <p className="rounded-lg bg-waiting-soft p-4 font-semibold text-waiting">
          {fillStockMessage("neverCounted", { n: stock.neverCounted })}
        </p>
      )}
      <StockItems stock={stock} hasSwitch={stations.length > 1} />
    </div>
  );
}

function StockItems({ stock, hasSwitch }: { stock: StockItemList; hasSwitch: boolean }) {
  const [station, setStation] = useState<Station>("bar");
  const [chosen, setChosen] = useState<StockFilter>("all");
  const [search, setSearch] = useState("");

  const items = hasSwitch ? stock.items.filter((item) => item.station === station) : stock.items;
  const filters = stockFilters(items);
  // The chosen category may not be in the other station, or have lost its last item.
  const filter = filters.some(({ value }) => value === chosen) ? chosen : "all";
  const found = findStock(items, { filter, search });

  return (
    <>
      {hasSwitch && (
        <Chips legend="Station" options={STATIONS} selected={station} onSelect={setStation} />
      )}
      <Input
        type="search"
        aria-label="Search the stock"
        placeholder="Search the stock"
        autoComplete="off"
        className="sm:w-96"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <Chips legend="Items to show" options={filters} selected={filter} onSelect={setChosen} />
      <p className="text-sm text-muted-foreground">{dayText(stock.day)}</p>
      {found.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {emptyText(items.length > 0, filter, search)}
        </p>
      ) : (
        <ul
          aria-label="Stock items"
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-4"
        >
          {found.map((item) => (
            <li key={item.id} className="min-w-0">
              <StockCard item={item} day={stock.day} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
