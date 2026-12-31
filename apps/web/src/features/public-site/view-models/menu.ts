import type { PublicMenu, PublicMenuItem } from "@waldo/contracts";
import { ONLY_SERVE } from "@/shared/serves";

/** What the guests' menu shows of what the server sends; no React. */

/** The chip that filters nothing. The others are category ids. */
export const ALL = "all";

/** A chip for each top-level category; those inside one are headings under it. */
export function categoryChoices({ categories }: PublicMenu): { value: string; label: string }[] {
  return [
    { value: ALL, label: "All" },
    ...categories.map(({ id, name }) => ({ value: id, label: name })),
  ];
}

export function chosenCategories({ categories }: PublicMenu, chosen: string) {
  return chosen === ALL ? categories : categories.filter(({ id }) => id === chosen);
}

/**
 * The price that stands beside an item's name. `null` when its serves need
 * naming: there are several, or the only one is a "Bottle".
 */
export function onlyPrice({ serves }: PublicMenuItem): number | null {
  const [first, ...others] = serves;
  return first && others.length === 0 && first.name === ONLY_SERVE ? first.price : null;
}
