/** Station tickets (EPIC-03/D5, D6). Pure functions. */

export type Station = "bar" | "kitchen";

/** Bar before kitchen, so a mixed round's tickets are made in one order. */
const STATIONS: readonly Station[] = ["bar", "kitchen"];

/** The stations that have lines in a round, each with its lines' ids: one ticket each. */
export function splitByStation<T extends { id: string; station: Station }>(
  lines: readonly T[],
): { station: Station; lineIds: string[] }[] {
  return STATIONS.map((station) => ({
    station,
    lineIds: lines.filter((line) => line.station === station).map((line) => line.id),
  })).filter(({ lineIds }) => lineIds.length > 0);
}

/** "B-12", "K-104": the number counts from 1 each business day per station (DEC-0034). */
export function ticketLabel(station: Station, number: number): string {
  return `${station === "bar" ? "B" : "K"}-${number}`;
}

/** What the cashier's reasons read as, for the owner's notification. */
export const REJECT_REASON_TEXT = {
  item_unavailable: "Item unavailable",
  wrong_table: "Wrong table",
  needs_clarification: "Needs clarification",
  other: "Other",
} as const;
