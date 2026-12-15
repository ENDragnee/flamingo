/**
 * Calendar dates in a given time zone. Instants are stored as UTC
 * (timestamptz); "which day" questions (night audit, reports, a booking's
 * nights) are answered in the business's own time zone, which the app passes
 * in from its settings. The code goes through Intl, so it never assumes a
 * fixed offset or the absence of daylight saving.
 */

/** A calendar date, "YYYY-MM-DD", with no time zone attached. */
export type LocalDate = string & { readonly __brand: "LocalDate" };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    // en-CA formats as YYYY-MM-DD. Throws RangeError for an unknown zone.
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Is `timeZone` an IANA zone this runtime knows, e.g. "Africa/Addis_Ababa"? */
export function isTimeZone(timeZone: string): boolean {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The calendar date an instant falls on in `timeZone`. */
export function localDateOf(instant: Date, timeZone: string): LocalDate {
  return formatterFor(timeZone).format(instant) as LocalDate;
}

/** Checks a "YYYY-MM-DD" string is a real calendar date and brands it. */
export function localDate(value: string): LocalDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match ? new Date(Date.UTC(+match[1]!, +match[2]! - 1, +match[3]!)) : null;
  if (!date || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError(`Not a calendar date: ${value}`);
  }
  return value as LocalDate;
}

/** Adds whole days to a calendar date. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10) as LocalDate;
}

/** Number of nights between check-in and check-out dates. */
export function nightsBetween(checkIn: LocalDate, checkOut: LocalDate): number {
  return Math.round(
    (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000,
  );
}

/** The current time; injected in use cases so tests can fix it. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export function fixedClock(at: Date | string): Clock {
  const instant = new Date(at);
  return { now: () => new Date(instant) };
}
