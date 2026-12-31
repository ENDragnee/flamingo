import type { OrderableItem, ServingsLeft } from "@waldo/api-client";

/** Servings left by serve id. A serve that is not in it is not tracked. */
export type LeftByServe = ReadonlyMap<string, number>;

export const NOT_TRACKED: LeftByServe = new Map();

/** What the API answers; nothing while the venue does not track its stock (EPIC-09/D10). */
export const leftByServe = ({ tracking, serves }: ServingsLeft): LeftByServe =>
  tracking ? new Map(serves.map(({ serveId, left }) => [serveId, left])) : NOT_TRACKED;

/** No serve of the item can be made. One that is not tracked always can. */
export const noneLeft = ({ serves }: OrderableItem, left: LeftByServe): boolean =>
  serves.length > 0 && serves.every(({ id }) => left.get(id) === 0);

/** "5 left" or "None left"; `null` for a serve that is not tracked. */
export function leftText(left: number | undefined): string | null {
  if (left === undefined) return null;
  return left === 0 ? "None left" : `${left.toLocaleString("en")} left`;
}
