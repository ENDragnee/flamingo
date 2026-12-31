import { ApiError, type RevenueReport } from "@waldo/api-client";
import type { Dates } from "@/shared/date-range";
import { readRefusalOf, type ReadRefusal } from "@/shared/read-refusal";
import { daysIn } from "./dates";

/** v4's business chips. The kitchen is the restaurant's. */
export const BUSINESSES = [
  { value: "all", label: "All" },
  { value: "inn", label: "Inn" },
  { value: "restaurant", label: "Restaurant" },
  { value: "bar", label: "Bar" },
] as const;
export type Business = (typeof BUSINESSES)[number]["value"];

type Day = RevenueReport["byDay"][number];
type Station = "bar" | "kitchen" | "rooms";

/** What a day's revenue is made of, one part for each business. */
const PARTS: readonly { key: Station; label: string; business: Business }[] = [
  { key: "bar", label: "Bar", business: "bar" },
  { key: "kitchen", label: "Kitchen", business: "restaurant" },
  { key: "rooms", label: "Room nights", business: "inn" },
];

/** One series of the revenue per day. */
export interface Series {
  label: string;
  of: (day: Day) => number;
}

/** The series a chip shows: its own part, or each of them and what they come to. */
export const seriesOf = (business: Business): Series[] => [
  ...PARTS.filter((part) => business === "all" || part.business === business).map(
    ({ key, label }): Series => ({ label, of: (day) => day[key] }),
  ),
  ...(business === "all"
    ? [{ label: "Revenue", of: ({ bar, kitchen, rooms }: Day) => bar + kitchen + rooms }]
    : []),
];

/** "Up 12% on the 7 days before". A percentage of nothing says nothing, so then there is none. */
export function changeText({ revenue, previous }: Pick<RevenueReport, "revenue" | "previous">) {
  const days = daysIn(previous);
  const before = days === 1 ? "the day before" : `the ${days} days before`;
  if (previous.revenue <= 0) return `No revenue in ${before}`;
  if (revenue === previous.revenue) return `The same as ${before}`;
  const percent = Math.round((Math.abs(revenue - previous.revenue) / previous.revenue) * 100);
  return `${revenue > previous.revenue ? "Up" : "Down"} ${percent < 1 ? "less than 1" : percent}% on ${before}`;
}

const DATE_FIELDS: readonly (keyof Dates)[] = ["from", "to"];

/** Why a report did not come, at the date it is about (EPIC-07/D16). */
export const reportRefusalOf = (error: unknown, otherwise: string): ReadRefusal<keyof Dates> =>
  isRefused(error)
    ? { message: "You can't see the reports any more.", fields: {} }
    : readRefusalOf(error, otherwise, DATE_FIELDS);

/** Their permission or the `reporting` module is gone, so the figures must go too. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403;
