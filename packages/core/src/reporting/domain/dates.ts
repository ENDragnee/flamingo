import { MAX_RANGE_DAYS, REPORT_MESSAGES } from "@waldo/contracts";
import { localDateOf } from "@waldo/shared";
import type { DomainError } from "../../context";

/**
 * Report dates (EPIC-07/D3). Every figure has one local date in the venue's
 * time zone: money its business day's `businessDate`, a night its
 * `nightDate`, an audit entry the local date of `at`. A range is `from` and
 * `to`, both inclusive. Dates are "YYYY-MM-DD" strings, compared as strings.
 */

/** A local date, "YYYY-MM-DD". */
export type LocalDate = string;

/** `date` moved by `days` (negative for earlier). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** The venue's calendar date at `instant` (an audit entry's date, D3). */
export function localDateAt(instant: Date, timeZone: string): LocalDate {
  return localDateOf(instant, timeZone);
}

/**
 * The instants `[start, end)` of the range's local dates in `timeZone`, for
 * the audit log, whose entries are dated by the calendar (D3). Midnight is
 * found through Intl, so no fixed offset is assumed.
 */
export function instantsOf(range: DateRange, timeZone: string): { start: Date; end: Date } {
  return {
    start: startOfLocalDate(range.from, timeZone),
    end: startOfLocalDate(addDays(range.to, 1), timeZone),
  };
}

/** The first instant of `date` in `timeZone`. */
export function startOfLocalDate(date: LocalDate, timeZone: string): Date {
  // Start from midnight UTC and correct by the zone's offset there; a second
  // pass settles a date whose offset changes around midnight.
  let guess = Date.parse(`${date}T00:00:00Z`);
  for (let pass = 0; pass < 2; pass++)
    guess = Date.parse(`${date}T00:00:00Z`) - offsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** The zone's offset from UTC at `instant`, in milliseconds (+03:00 is 3 hours). */
export function offsetMs(instant: Date, timeZone: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(instant)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name ?? "");
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return (match[1] === "-" ? -1 : 1) * minutes * 60_000;
}

export interface DateRange {
  from: LocalDate;
  to: LocalDate;
}

/** The screens' presets (D3), computed from the current business date. */
export const REPORT_PRESETS = [
  "today",
  "yesterday",
  "last-7-days",
  "this-week",
  "last-week",
  "this-month",
  "last-month",
] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/**
 * The current business date (D3): the open day's `businessDate`, or the
 * venue's calendar date at `now` when no day is open. So at 01:00 on 14
 * December with 13 December's day still open, it is 13 December.
 */
export function currentBusinessDate(
  openDay: { businessDate: LocalDate } | null,
  now: Date,
  timeZone: string,
): LocalDate {
  return openDay?.businessDate ?? localDateOf(now, timeZone);
}

/** Days from `from` to `to`, both counted: a range of one date is 1. */
export function daysIn({ from, to }: DateRange): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

/** Every date of the range, oldest first. */
export function datesOf(range: DateRange): LocalDate[] {
  const dates: LocalDate[] = [];
  for (let date = range.from; date <= range.to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** Whether `date` is in the range, both ends included. */
export function inRange(date: LocalDate, range: DateRange): boolean {
  return date >= range.from && date <= range.to;
}

/** The same-length range just before (D8's `previous`): 8–14 Dec gives 1–7 Dec. */
export function previousRange(range: DateRange): DateRange {
  const days = daysIn(range);
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

/** Monday of the week `date` is in: weeks run Monday to Sunday (D3). */
function mondayOf(date: LocalDate): LocalDate {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 is Sunday
  return addDays(date, -((weekday + 6) % 7));
}

function firstOfMonth(date: LocalDate): LocalDate {
  return `${date.slice(0, 7)}-01`;
}

/** The range of a preset, from the current business date (D3). */
export function presetRange(preset: ReportPreset, current: LocalDate): DateRange {
  switch (preset) {
    case "today":
      return { from: current, to: current };
    case "yesterday": {
      const yesterday = addDays(current, -1);
      return { from: yesterday, to: yesterday };
    }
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
      const first = firstOfMonth(addDays(firstOfMonth(current), -1));
      return { from: first, to: addDays(firstOfMonth(current), -1) };
    }
  }
}

/** A `validation` refusal on one field, as D16 names them. */
export function fieldRefusal(field: string, message: string): DomainError {
  return {
    code: "validation",
    message: "Some fields are not valid",
    fields: [{ field, messages: [message] }],
  };
}

/**
 * D3's range rules, on `to`: the dates the wrong way round, then more than
 * 366 days. The query schemas check the same; a use case calls this for a
 * range it filled in itself (the audit log's defaults).
 */
export function rangeRefusal(range: DateRange): DomainError | null {
  if (range.from > range.to) return fieldRefusal("to", REPORT_MESSAGES.endBeforeStart);
  if (daysIn(range) > MAX_RANGE_DAYS) return fieldRefusal("to", REPORT_MESSAGES.rangeTooLong);
  return null;
}
