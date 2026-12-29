import type { OrderableMenu, Station } from "@waldo/api-client";
import { refusalOf as sharedRefusalOf } from "@/shared/api-refusal";
import { findOrderable, type OrderableSection } from "./orderable-menu";

export interface SoldOutFilter {
  search: string;
  onlySoldOut: boolean;
}

/** The menu's items prepared at `stations`, by category, that a filter leaves. */
export function stationSections(
  menu: OrderableMenu,
  stations: readonly Station[],
  { search, onlySoldOut }: SoldOutFilter,
): OrderableSection[] {
  return findOrderable(menu, { search, categoryId: null })
    .map((section) => ({
      ...section,
      items: section.items.filter(
        ({ station, soldOut }) => stations.includes(station) && (soldOut || !onlySoldOut),
      ),
    }))
    .filter(({ items }) => items.length > 0);
}

export const countItems = (sections: readonly OrderableSection[]): number =>
  sections.reduce((total, { items }) => total + items.length, 0);

/** Why an item could not be marked. The list is read again after every try. */
export const soldOutRefusalOf = (error: unknown): string =>
  sharedRefusalOf(error, {
    changedElsewhere: "Someone else just changed this item. The list now shows how it stands.",
    notFound: "This item is no longer on the menu.",
  }).message;
