/**
 * What sending a draft finds when it compares each line with the menu now
 * (EPIC-03/D4). Pure: the use case reads the lines and the menu.
 */

type Station = "bar" | "kitchen";

export interface DraftLine {
  id: string;
  itemName: string;
  serveName: string;
  station: Station;
  unitPrice: number;
  /** The menu as it is now. */
  current: {
    itemName: string;
    serveName: string;
    station: Station;
    price: number;
    soldOut: boolean;
    hidden: boolean;
    retired: boolean;
    /** Stock's servings left is 0 (EPIC-09/D4); left out when stock is not tracked. */
    noneLeft?: boolean;
  };
}

export interface SendCheck {
  /**
   * Lines whose item is sold out or hidden, or whose serve is retired or has
   * none left in stock: the send is refused.
   */
  unavailable: { roundItemId: string; itemName: string; serveName: string }[];
  /** Lines whose copied name, serve, station or price differ from the menu: refreshed. */
  stale: {
    roundItemId: string;
    itemName: string;
    serveName: string;
    station: Station;
    price: number;
  }[];
  /** Of the stale lines, those whose price changed: the send stops once to show them. */
  prices: {
    roundItemId: string;
    itemName: string;
    serveName: string;
    oldPrice: number;
    newPrice: number;
  }[];
}

export function checkDraft(lines: DraftLine[]): SendCheck {
  const check: SendCheck = { unavailable: [], stale: [], prices: [] };
  for (const line of lines) {
    const { current } = line;
    if (current.soldOut || current.hidden || current.retired || current.noneLeft) {
      check.unavailable.push({
        roundItemId: line.id,
        itemName: current.itemName,
        serveName: current.serveName,
      });
      continue;
    }
    const changed =
      line.itemName !== current.itemName ||
      line.serveName !== current.serveName ||
      line.station !== current.station ||
      line.unitPrice !== current.price;
    if (changed) {
      check.stale.push({
        roundItemId: line.id,
        itemName: current.itemName,
        serveName: current.serveName,
        station: current.station,
        price: current.price,
      });
    }
    if (line.unitPrice !== current.price) {
      check.prices.push({
        roundItemId: line.id,
        itemName: current.itemName,
        serveName: current.serveName,
        oldPrice: line.unitPrice,
        newPrice: current.price,
      });
    }
  }
  return check;
}
