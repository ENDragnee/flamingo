import type { Dates } from "@/shared/date-range";

/**
 * The presets of EPIC-07/D3. The rule is `presetRange` of `@waldo/core`, which
 * a screen may not import, so it is written again here and tested on the same dates.
 */
export const PRESETS = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last-7-days", label: "Last 7 days" },
  { value: "this-week", label: "This week" },
  { value: "last-week", label: "Last week" },
  { value: "this-month", label: "This month" },
  { value: "last-month", label: "Last month" },
] as const;
export type Preset = (typeof PRESETS)[number]["value"];

/** `date` moved by `days`, earlier when negative. */
function addDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/** Weeks run from Monday to Sunday. */
const mondayOf = (date: string) =>
  addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
const firstOfMonth = (date: string) => `${date.slice(0, 7)}-01`;

/** The dates of a preset, counted from the current business date. */
export function presetRange(preset: Preset, current: string): Dates {
  switch (preset) {
    case "today":
      return { from: current, to: current };
    case "yesterday":
      return { from: addDays(current, -1), to: addDays(current, -1) };
    case "last-7-days":
      return { from: addDays(current, -6), to: current };
    case "this-week": {
      const monday = mondayOf(current);
      return { from: monday, to: addDays(monday, 6) };
    }
    case "last-week": {
      const monday = addDays(mondayOf(current), -7);
      return { from: monday, to: addDays(monday, 6) };
    }
    case "this-month": {
      const first = firstOfMonth(current);
      return { from: first, to: addDays(firstOfMonth(addDays(first, 31)), -1) };
    }
    case "last-month": {
      const last = addDays(firstOfMonth(current), -1);
      return { from: firstOfMonth(last), to: last };
    }
  }
}

/** What staff chose: a preset, which moves with the business date, or two dates of their own. */
export type Choice = { preset: Preset } | { dates: Dates };

/** The dates chosen; `null` while a preset waits for the business date it counts from. */
export function datesOf(choice: Choice, current: string | null): Dates | null {
  if ("dates" in choice) return choice.dates;
  return current === null ? null : presetRange(choice.preset, current);
}

/** Days from `from` to `to`, both counted. */
export const daysIn = ({ from, to }: Dates): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

// A business date is the venue's already, so it is read as it stands.
const short = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});
const long = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "Wed 30 Dec". */
export const dayText = (date: string): string => short.format(new Date(date)).replace(",", "");

/** "30 Dec 2026". */
export const dateText = (date: string): string => long.format(new Date(date));

/** "30 Dec 2026", or "24 Dec 2026 to 30 Dec 2026". */
export const rangeText = ({ from, to }: Dates): string =>
  from === to ? dateText(from) : `${dateText(from)} to ${dateText(to)}`;
