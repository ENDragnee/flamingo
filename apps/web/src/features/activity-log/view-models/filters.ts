import type { AuditActionGroup, AuditOutcome, ExportAuditEntriesData } from "@waldo/api-client";
import type { Dates } from "@/shared/date-range";
import { readRefusalOf, type ReadRefusal } from "@/shared/read-refusal";

export interface Filters {
  /** `null` until staff choose one: then none is sent, and the API takes its own today. */
  dates: Dates | null;
  actorId: string;
  group: AuditActionGroup | "";
  outcome: AuditOutcome | "";
}

export const NO_FILTERS: Filters = { dates: null, actorId: "", group: "", outcome: "" };

export type LogQuery = NonNullable<ExportAuditEntriesData["query"]>;

/**
 * The filters as the API takes them, for the list and the export alike. Both
 * dates go together: a missing one would become today by itself (EPIC-07/D13).
 */
export const queryOf = ({ dates, actorId, group, outcome }: Filters): LogQuery => ({
  ...dates,
  ...(actorId && { actorId }),
  ...(group && { group }),
  ...(outcome && { outcome }),
});

export const sameQuery = (a: LogQuery, b: LogQuery) => JSON.stringify(a) === JSON.stringify(b);

export type FilterField = "from" | "to" | "actorId";
export type FieldProblems = Partial<Record<FilterField, string>>;

const FILTER_FIELDS: readonly FilterField[] = ["from", "to", "actorId"];

/** Why the API didn't answer; `otherwise` is said when it gave no reason that staff can act on. */
export const logRefusalOf = (error: unknown, otherwise: string): ReadRefusal<FilterField> =>
  readRefusalOf(error, otherwise, FILTER_FIELDS);
