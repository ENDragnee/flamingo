"use client";

import type { OrderableItem, OrderableServe } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useState } from "react";
import { useOrderableMenu } from "../hooks/use-orderable-menu";
import { useServingsLeft } from "../hooks/use-servings-left";
import {
  findOrderable,
  itemQuantity,
  lowestPrice,
  orderableCategories,
  serveLabel,
  type Quantities,
} from "../view-models/orderable-menu";
import { leftText, noneLeft, type LeftByServe } from "../view-models/servings-left";
import { CategoryChips } from "./category-chips.client";

interface Ordering {
  /** How many of each serve are in the round now, by serve id. */
  quantities: Quantities;
  onAdd: (serve: OrderableServe, item: OrderableItem) => void;
  onRemove: (serve: OrderableServe, item: OrderableItem) => void;
}

/**
 * The menu staff order from (FEATURE-0205, task 5.3). An item with one serve
 * is added in one tap; one with several asks which. The screen that shows it
 * holds the round. A serve with a recipe says how many are left, and can't be
 * added at 0 (FEATURE-0910); a round with more than are left is allowed.
 */
export function OrderableMenu(ordering: Ordering) {
  const { menu, error } = useOrderableMenu();
  const left = useServingsLeft();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the menu. Reload the page to try again.
      </p>
    );
  }
  if (!menu) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const categories = orderableCategories(menu);
  // The chosen category can leave the menu while the screen is open.
  const selectedId = categories.some(({ id }) => id === categoryId) ? categoryId : null;
  const sections = findOrderable(menu, { search, categoryId: selectedId });

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Input
        type="search"
        aria-label="Search the menu"
        placeholder="Search the menu"
        autoComplete="off"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {/* One row that scrolls sideways on a phone, so the items stay in sight. */}
      <CategoryChips
        categories={categories}
        selectedId={selectedId}
        onSelect={setCategoryId}
        className="min-w-0 p-0.5 max-[639px]:flex-nowrap max-[639px]:overflow-x-auto max-[639px]:pb-2"
        selectedClassName="border-primary bg-primary text-primary-foreground"
      />
      {sections.length === 0 && (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {categories.length > 0 ? "Nothing matches that search." : "The menu is empty."}
        </p>
      )}
      {sections.map((section) => (
        <section key={section.id} aria-label={section.name} className="flex flex-col gap-2">
          <h3 className="font-bold">
            {section.parentName && (
              <span className="font-semibold text-muted-foreground">{section.parentName} › </span>
            )}
            {section.name}
          </h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(10rem,100%),1fr))] gap-2.5">
            {section.items.map((item) => (
              <ItemTile key={item.id} item={item} left={left} {...ordering} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface TileProps extends Ordering {
  item: OrderableItem;
  left: LeftByServe;
}

function ItemTile({ item, left, ...ordering }: TileProps) {
  const [choosing, setChoosing] = useState(false);
  const servesId = useId();
  const [onlyServe, ...others] = item.serves;
  const hasChoice = others.length > 0;
  const quantity = itemQuantity(item, ordering.quantities);
  const unavailable = item.soldOut || noneLeft(item, left);

  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3",
        quantity > 0 && "border-primary",
        choosing && hasChoice && "col-span-full",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <b className="min-w-0 leading-tight break-words">{item.name}</b>
        {item.tags.map((tag) => (
          <Badge key={tag} className="text-xs">
            {tag}
          </Badge>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
        <span>
          {hasChoice && <span className="text-muted-foreground">from </span>}
          <Money amount={santim(lowestPrice(item))} />
        </span>
        {unavailable ? (
          <Badge tone="trouble">{item.soldOut ? "Sold out" : "None left"}</Badge>
        ) : (
          !hasChoice && onlyServe && <Left left={left.get(onlyServe.id)} />
        )}
      </div>
      {hasChoice ? (
        <>
          <Button
            type="button"
            variant="outline"
            className="mt-auto w-full"
            aria-expanded={choosing}
            aria-controls={servesId}
            aria-label={`${choosing ? "Close" : "Choose"} serves of ${item.name}`}
            // What is already in the round can still be taken out.
            disabled={unavailable && quantity === 0 && !choosing}
            onClick={() => setChoosing(!choosing)}
          >
            {choosing ? "Close" : "Choose"}
            {!choosing && quantity > 0 && ` · ${quantity}`}
          </Button>
          <ul id={servesId} hidden={!choosing} className="divide-y border-t">
            {item.serves.map((serve) => (
              <li key={serve.id} className="flex items-center gap-3 py-2 last:pb-0">
                <span className="min-w-0 flex-1 break-words">
                  <span className="block font-semibold">{serve.name}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Money amount={santim(serve.price)} className="text-sm" />
                    <Left left={left.get(serve.id)} />
                  </span>
                </span>
                <Stepper
                  item={item}
                  serve={serve}
                  canAdd={!item.soldOut && left.get(serve.id) !== 0}
                  className="w-32"
                  {...ordering}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        onlyServe && (
          <Stepper
            item={item}
            serve={onlyServe}
            canAdd={!unavailable}
            className="mt-auto"
            {...ordering}
          />
        )
      )}
    </li>
  );
}

/** "5 left" beside a tracked serve, and "None left" at 0. */
function Left({ left }: { left: number | undefined }) {
  const text = leftText(left);
  if (text === null) return null;
  return left === 0 ? (
    <Badge tone="trouble">{text}</Badge>
  ) : (
    <span className="text-sm text-muted-foreground tabular-nums">{text}</span>
  );
}

interface StepperProps extends Ordering {
  item: OrderableItem;
  serve: OrderableServe;
  canAdd: boolean;
  className: string;
}

function Stepper({ item, serve, canAdd, quantities, onAdd, onRemove, className }: StepperProps) {
  const quantity = quantities[serve.id] ?? 0;
  const label = serveLabel(item, serve);
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="text-xl"
        aria-label={`Remove one ${label}`}
        disabled={quantity === 0}
        onClick={() => onRemove(serve, item)}
      >
        −
      </Button>
      <output aria-label={`${label} in the round`} className="font-bold tabular-nums">
        {quantity}
      </output>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="text-xl"
        aria-label={`Add one ${label}`}
        disabled={!canAdd}
        onClick={() => onAdd(serve, item)}
      >
        +
      </Button>
    </div>
  );
}
