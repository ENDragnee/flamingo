import type {
  AuditActionGroup,
  AuditEntry,
  AuditOutcome,
  ExportAuditEntriesData,
} from "@waldo/api-client";
import { MAX_RANGE_DAYS } from "@waldo/contracts";
import { addDays, type LocalDate } from "@waldo/shared";
import type { Dates } from "@/shared/date-range";
import { readRefusalOf, type ReadRefusal } from "@/shared/read-refusal";

/** One booking, bill or other record, as its entries name it. */
export interface LogRecord {
  entityType: AuditEntry["entityType"];
  entityId: string;
}

export interface Filters {
  /** `null` until staff choose one: then none is sent, and the API takes its own today. */
  dates: Dates | null;
  actorId: string;
  group: AuditActionGroup | "";
  outcome: AuditOutcome | "";
  /** Only this record's entries: its history. */
  record: LogRecord | null;
}

export const NO_FILTERS: Filters = {
  dates: null,
  actorId: "",
  group: "",
  outcome: "",
  record: null,
};

/** The record an entry is about, when it names one. */
export const recordOf = ({ entityType, entityId }: AuditEntry): LogRecord | null =>
  entityId === null ? null : { entityType, entityId };

/**
 * The dates a record's history starts on: as many as the API allows, up to
 * today, or from `date`, the day of the entry it was opened from, when that is
 * longer ago.
 */
export function historyDates(date: LocalDate, today: LocalDate): Dates {
  const earliest = addDays(today, 1 - MAX_RANGE_DAYS);
  return date < earliest
    ? { from: date, to: addDays(date, MAX_RANGE_DAYS - 1) }
    : { from: earliest, to: today };
}

export type LogQuery = NonNullable<ExportAuditEntriesData["query"]>;

/**
 * The filters as the API takes them, for the list and the export alike. Both
 * dates go together: a missing one would become today by itself (EPIC-07/D13).
 */
export const queryOf = ({ dates, actorId, group, outcome, record }: Filters): LogQuery => ({
  ...dates,
  ...(actorId && { actorId }),
  ...(group && { group }),
  ...(outcome && { outcome }),
  ...record,
});

export const sameQuery = (a: LogQuery, b: LogQuery) => JSON.stringify(a) === JSON.stringify(b);

export type FilterField = "from" | "to" | "actorId";
export type FieldProblems = Partial<Record<FilterField, string>>;

const FILTER_FIELDS: readonly FilterField[] = ["from", "to", "actorId"];

/** Why the API didn't answer; `otherwise` is said when it gave no reason that staff can act on. */
export const logRefusalOf = (error: unknown, otherwise: string): ReadRefusal<FilterField> =>
  readRefusalOf(error, otherwise, FILTER_FIELDS);
