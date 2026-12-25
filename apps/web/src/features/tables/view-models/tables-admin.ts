import { refusalOf as sharedRefusalOf, type Refusal } from "@/shared/api-refusal";
import type { VenueSection, VenueTable, VenueTableDetails } from "@/shared/pending-api/venue";

export const sectionRefusalOf = (error: unknown): Refusal =>
  sharedRefusalOf(error, {
    changedElsewhere: "Someone else changed the sections since the page loaded. Reload the page.",
    notFound: "This section no longer exists. Reload the page.",
  });

export const tableRefusalOf = (error: unknown): Refusal =>
  sharedRefusalOf(error, {
    changedElsewhere:
      "Someone else changed this table since the page loaded. Reload the page to see it.",
    notFound: "This table no longer exists. Reload the page.",
  });

/** T2 before T10. */
const byLabel = (a: VenueTable, b: VenueTable) =>
  a.label.localeCompare(b.label, "en", { numeric: true });

export interface SectionGroup {
  section: VenueSection;
  tables: VenueTable[];
}

/** Every section in order with its tables, the empty ones too; `ids` is an order being saved. */
export function sectionGroups(
  sections: readonly VenueSection[],
  tables: readonly VenueTable[],
  ids?: readonly string[],
): SectionGroup[] {
  const place = ({ id, sortOrder }: VenueSection) => ids?.indexOf(id) ?? sortOrder;
  return [...sections]
    .sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name))
    .map((section) => ({
      section,
      tables: tables.filter(({ sectionId }) => sectionId === section.id).sort(byLabel),
    }));
}

/** `ids` with one moved a place up (-1) or down (1). */
export function shift(ids: readonly string[], id: string, by: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const next = ids.filter((other) => other !== id);
  next.splice(from + by, 0, id);
  return next;
}

export const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** Whether the table is free now, in the words the list and the form use. */
export function tableStatus({ inUse }: VenueTable) {
  if (inUse === "open_bill") {
    return {
      label: "Open bill",
      tone: "waiting",
      why: "It has an open bill. Remove it once the bill is paid.",
    } as const;
  }
  if (inUse === "reserved") {
    return {
      label: "Reserved",
      tone: "preparing",
      why: "It has a reservation coming up. Remove it once that is over or moved.",
    } as const;
  }
  return { label: "Free", tone: "ready", why: null } as const;
}

/** A table as typed. */
export interface TableDraft {
  label: string;
  sectionId: string;
  seats: string;
}

export const tableDraft = ({ label, sectionId, seats }: VenueTable): TableDraft => ({
  label,
  sectionId,
  seats: String(seats),
});

export type Problems = Readonly<Record<string, string>>;

/** The table to send, or what to fix first (venue-layout spec, "Tables"). */
export function readTable(
  draft: TableDraft,
): { details: VenueTableDetails; problems?: never } | { details?: never; problems: Problems } {
  const label = draft.label.trim();
  const typed = draft.seats.trim();
  const seats = /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  const problems: Problems = {
    ...(label ? {} : { label: "Enter a label, like V6" }),
    ...(draft.sectionId ? {} : { sectionId: "Choose a section" }),
    ...(seats > 0 ? {} : { seats: "Enter how many seats, like 4" }),
  };
  return Object.keys(problems).length > 0
    ? { problems }
    : { details: { label, sectionId: draft.sectionId, seats } };
}
