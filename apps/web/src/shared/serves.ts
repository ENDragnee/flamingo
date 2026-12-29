/**
 * What an item's one serve is called when admin gave only a price
 * (EPIC-02/D2). It says nothing to staff, so screens leave it out.
 */
export const ONLY_SERVE = "Regular";

/** "St. George", or "Tej, Bottle" for an item with more than one serve. */
export const lineName = ({ itemName, serveName }: { itemName: string; serveName: string }) =>
  serveName === ONLY_SERVE ? itemName : `${itemName}, ${serveName}`;
