import type { AuditEntryDetail } from "@waldo/api-client";

/** Reads an entry's moment on the venue's clock. */
export function logClock(timeZone: string) {
  const parts = { timeZone, day: "numeric", month: "short", year: "numeric" } as const;
  const date = new Intl.DateTimeFormat("en-GB", parts);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const seconds = new Intl.DateTimeFormat("en-GB", { timeZone, timeStyle: "medium" });
  return {
    /** "30 Dec 2026": the log goes back over years. */
    date: (at: string) => date.format(new Date(at)),
    /** "20:00". */
    time: (at: string) => time.format(new Date(at)),
    /** "30 Dec 2026, 20:00:05". */
    exact: (at: string) => `${date.format(new Date(at))}, ${seconds.format(new Date(at))}`,
  };
}
export type LogClock = ReturnType<typeof logClock>;

/** A stored field's path as words: "changes.discountLimit" is "Changes › discount limit". */
export function fieldName(path: string): string {
  if (path === "") return "Value";
  const words = path
    .replaceAll(
      /([a-z0-9])([A-Z])/g,
      (_, end: string, start: string) => `${end} ${start.toLowerCase()}`,
    )
    .replaceAll(".", " › ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A stored value as text, just as it was written: redacted ones already say so. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return "none";
  if (value === "") return "empty";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

type Change = AuditEntryDetail["changes"]["changes"][number];

export interface ChangeLine {
  field: string;
  /** What to say of it: an added field had no value before, a removed one has none after. */
  sides: readonly { label: "Before" | "After"; text: string }[];
}

export const changeLine = ({ path, before, after, kind }: Change): ChangeLine => ({
  field: fieldName(path),
  sides: [
    { label: "Before", text: kind === "added" ? "not set" : valueText(before) },
    { label: "After", text: kind === "removed" ? "not set" : valueText(after) },
  ],
});

/** Whether a value holds a number anywhere: money is stored in santim (DEC-0021). */
export function hasNumber(value: unknown): boolean {
  if (typeof value === "number") return true;
  return typeof value === "object" && value !== null && Object.values(value).some(hasNumber);
}

/** The entry's other facts, such as the permission a refused request needed. */
export function factsOf(metadata: unknown): { field: string; text: string }[] {
  if (metadata === null || metadata === undefined) return [];
  if (typeof metadata !== "object" || Array.isArray(metadata)) {
    return [{ field: "Note", text: valueText(metadata) }];
  }
  return Object.entries(metadata).map(([key, value]) => ({
    field: fieldName(key),
    text: valueText(value),
  }));
}
