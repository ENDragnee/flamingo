"use client";

import type { PublicMenu, PublicMenuItem } from "@waldo/contracts";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useState } from "react";
import { Chips } from "@/shared/chips.client";
import { ALL, categoryChoices, chosenCategories, onlyPrice } from "../view-models/menu";

/**
 * The menu as guests read it, on `/menu` and on a table's page (EPIC-08/D22):
 * a chip for each category, and its items with what they cost.
 */
export function MenuList({ menu }: { menu: PublicMenu }) {
  const [chosen, setChosen] = useState(ALL);
  const choices = categoryChoices(menu);
  // The chosen category can leave the menu while the page is open.
  const selected = choices.some(({ value }) => value === chosen) ? chosen : ALL;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {menu.categories.length > 1 && (
        // One row that scrolls sideways on a phone, so the items stay in sight.
        <Chips
          legend="Category"
          options={choices}
          selected={selected}
          onSelect={setChosen}
          className="min-w-0 p-0.5 max-[639px]:flex-nowrap max-[639px]:overflow-x-auto max-[639px]:pb-2"
          selectedClassName="border-primary bg-primary text-primary-foreground"
        />
      )}
      {chosenCategories(menu, selected).map((category) => (
        <Category key={category.id} category={category} />
      ))}
    </div>
  );
}

function Category({ category }: { category: PublicMenu["categories"][number] }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="text-2xl font-bold wrap-anywhere">
        {category.name}
      </h2>
      <Items items={category.items} />
      {category.children.map((child) => (
        <div key={child.id} className="mt-5">
          <h3 className="text-lg font-bold wrap-anywhere">{child.name}</h3>
          <Items items={child.items} />
        </div>
      ))}
    </section>
  );
}

function Items({ items }: { items: PublicMenuItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-1 grid gap-x-10 md:grid-cols-2">
      {items.map((item) => (
        <Item key={item.id} item={item} />
      ))}
    </ul>
  );
}

function Item({ item }: { item: PublicMenuItem }) {
  const price = onlyPrice(item);
  return (
    <li className={cn("min-w-0 border-b py-3", item.soldOut && "text-muted-foreground")}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <b className="min-w-0 wrap-anywhere">{item.name}</b>{" "}
          {item.soldOut && <Badge tone="trouble">Sold out</Badge>}{" "}
          {item.tags.map((tag) => (
            <Badge key={tag} className="max-w-full text-xs wrap-anywhere whitespace-normal">
              {tag}
            </Badge>
          ))}
        </span>{" "}
        {price !== null && <Money amount={santim(price)} className="font-semibold" />}
      </div>
      {item.description && (
        <p className="mt-1 max-w-[56ch] text-sm wrap-anywhere text-muted-foreground">
          {item.description}
        </p>
      )}
      {price === null && (
        <ul aria-label={`${item.name} prices`} className="mt-1.5 flex flex-col gap-1">
          {item.serves.map((serve) => (
            <li key={serve.name} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 wrap-anywhere">{serve.name}</span>{" "}
              <Money amount={santim(serve.price)} className="font-semibold" />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
