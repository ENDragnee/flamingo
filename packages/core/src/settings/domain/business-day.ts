import { localDateOf } from "@waldo/shared";

/** A business day's date: the venue's calendar date at `now`, as midnight UTC. */
export function businessDateOf(now: Date, timeZone: string): Date {
  return new Date(`${localDateOf(now, timeZone)}T00:00:00Z`);
}
