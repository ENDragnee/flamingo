"use client";

import type { OrderableItem, Station } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import { useOrderableMenu } from "../hooks/use-orderable-menu";
import { useSoldOut } from "../hooks/use-sold-out";
import { countItems, stationSections } from "../view-models/sold-out";

/**
 * What the kitchen, the bar and the cashier mark sold out during service
 * (EPIC-02/D4): the items prepared at `stations`, each with one button.
 * Items keep their place when marked, so the next tap lands where it should.
 */
export function SoldOutList({ stations }: { stations: readonly Station[] }) {
  const { menu, error } = useOrderableMenu();
  const { toggle, pending, item: marked, done, refusal } = useSoldOut();
  const [search, setSearch] = useState("");
  const [onlySoldOut, setOnlySoldOut] = useState(false);
  const headingId = useId();

  if (error) {
    return (
      <p role="alert" className="mt-4 rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the menu. Reload the page to try again.
      </p>
    );
  }
  if (!menu) {
    return <div aria-hidden="true" className="mt-4 h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const sections = stationSections(menu, stations, { search, onlySoldOut });
  const soldOut = countItems(stationSections(menu, stations, { search: "", onlySoldOut: true }));

  return (
    <section
      aria-labelledby={headingId}
      className="mt-4 flex flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <header>
        <h2 id={headingId} className="text-lg font-bold">
          Sold out
        </h2>
        <p className="text-sm text-muted-foreground">
          Mark what has run out. Waiters see it at once and can&apos;t add it.
        </p>
      </header>
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          aria-label="Search items"
          placeholder="Search items"
          autoComplete="off"
          className="min-w-0 flex-1 basis-60"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button
          type="button"
          variant={onlySoldOut ? "default" : "outline"}
          aria-pressed={onlySoldOut}
          onClick={() => setOnlySoldOut(!onlySoldOut)}
        >
          Only sold out · {soldOut}
        </Button>
      </div>
      <Outcome
        done={
          done && marked
            ? `${marked.name} is ${marked.soldOut ? "available again" : "sold out"}.`
            : null
        }
        refusal={refusal && marked ? `${marked.name}: ${refusal}` : null}
      />
      {sections.length === 0 && (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {search.trim()
            ? "Nothing matches that search."
            : onlySoldOut
              ? "Nothing is sold out."
              : "There is nothing on the menu here."}
        </p>
      )}
      {sections.map((section) => (
        <section key={section.id} aria-label={section.name}>
          <h3 className="font-bold">
            {section.parentName && (
              <span className="font-semibold text-muted-foreground">{section.parentName} › </span>
            )}
            {section.name}
          </h3>
          <ul className="divide-y">
            {section.items.map((item) => (
              <ItemRow
                key={item.id}
                item={item}
                pending={pending && marked?.id === item.id}
                onToggle={toggle}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

interface ItemRowProps {
  item: OrderableItem;
  pending: boolean;
  onToggle: (item: OrderableItem) => void;
}

function ItemRow({ item, pending, onToggle }: ItemRowProps) {
  const { name, soldOut } = item;
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 font-semibold break-words">{name}</span>
        {soldOut && <Badge tone="trouble">Sold out</Badge>}
      </span>
      <Button
        type="button"
        variant="outline"
        className="w-36"
        aria-label={soldOut ? `Make ${name} available` : `Mark ${name} sold out`}
        // Not `disabled`, which would drop the keyboard's focus.
        aria-disabled={pending}
        onClick={() => {
          if (!pending) onToggle(item);
        }}
      >
        {soldOut ? "Make available" : "Mark sold out"}
      </Button>
    </li>
  );
}
