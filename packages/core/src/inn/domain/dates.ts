/**
 * The inn's day (EPIC-06/D3). Stays are the venue's local dates,
 * "YYYY-MM-DD", compared as strings; nights are `[checkInDate,
 * checkOutDate)`. Through Intl, so no fixed offset is assumed.
 */

/** A local date, "YYYY-MM-DD". */
export type LocalDate = string;

/** The two dates every inn rule and list is defined in (D3). */
export interface InnDay {
  /** The local calendar date. */
  today: LocalDate;
  /**
   * The night in progress: `today` from the check-out time on, the day
   * before until then. At 09:00 on 13 December it is 12 December; at 11:00
   * it is 13 December.
   */
  currentNight: LocalDate;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The venue's wall clock at `now`: its date and its "HH:MM". */
export function wallClockOf(now: Date, timeZone: string): { date: LocalDate; time: string } {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(now)
      .map(({ type, value }) => [type, value]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute", string>;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/**
 * `today` and `currentNight` at `now` (D3). `checkOutTime` is "HH:MM": at
 * that minute the night that was in progress ends and today's begins.
 */
export function localDay(now: Date, timeZone: string, checkOutTime: string): InnDay {
  const { date, time } = wallClockOf(now, timeZone);
  return { today: date, currentNight: time >= checkOutTime ? date : addDays(date, -1) };
}

/** `date` moved by `days` (negative for earlier). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Days from `from` to `to`: the number of nights of a stay. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The nights of `[checkIn, checkOut)`: a 12 to 14 December stay is the 12th and the 13th. */
export function nightsOf(checkIn: LocalDate, checkOut: LocalDate): LocalDate[] {
  const nights: LocalDate[] = [];
  for (let night = checkIn; night < checkOut; night = addDays(night, 1)) nights.push(night);
  return nights;
}

/** A stay's dates and its number of nights. */
export function stayDates(checkIn: LocalDate, checkOut: LocalDate) {
  return { checkInDate: checkIn, checkOutDate: checkOut, nights: daysBetween(checkIn, checkOut) };
}

/**
 * A `@db.Date` column's value as a local date. Prisma reads a `date` as
 * midnight UTC, so its UTC date is the stored date.
 */
export function dateOf(value: Date): LocalDate {
  return value.toISOString().slice(0, 10);
}

/** A local date as Prisma writes a `@db.Date` column. */
export function dbDate(date: LocalDate): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Dec", as folio lines and messages show a night. */
export function shortDate(date: LocalDate): string {
  const [, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${day} ${MONTHS[month - 1]}`;
}
