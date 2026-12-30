import {
  ApiError,
  type AuditActionGroup,
  type AuditOutcome,
  type ExportAuditEntriesData,
} from "@waldo/api-client";
import { refusalOf, SERVER_UNREACHABLE, SIGNED_OUT } from "@/shared/api-refusal";

/** Two of the venue's calendar dates, "YYYY-MM-DD", both included. "" while one is being typed. */
export interface Dates {
  from: string;
  to: string;
}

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

const FILTER_FIELDS: readonly string[] = ["from", "to", "actorId"] satisfies FilterField[];

/** A date left empty can't be sent. The API checks everything else. */
export const emptyDates = (dates: Dates | null): FieldProblems => ({
  ...(dates?.from === "" && { from: "Choose a date" }),
  ...(dates?.to === "" && { to: "Choose a date" }),
});

/** Why the API didn't answer, in its own words where it has some (EPIC-07/D16). */
export interface LogRefusal {
  message: string;
  /** The words again, for the filter they are about. */
  fields: FieldProblems;
}

/** `otherwise` is said when the API gave no reason that staff can act on. */
export function logRefusalOf(error: unknown, otherwise: string): LogRefusal {
  const say = (message: string): LogRefusal => ({ message, fields: {} });
  if (!(error instanceof ApiError)) return say(otherwise);
  if (error.status === 0) return say(SERVER_UNREACHABLE);
  switch (error.code) {
    case "unauthenticated":
      return say(SIGNED_OUT);
    // It took too long; the API says what to do.
    case "unavailable":
    case "not_found":
      return say(error.message || otherwise);
    case "validation": {
      const { message, fields } = refusalOf(error, { changedElsewhere: "", notFound: "" });
      return {
        message: Object.values(fields)[0] ?? message,
        fields: Object.fromEntries(
          Object.entries(fields).filter(([field]) => FILTER_FIELDS.includes(field)),
        ),
      };
    }
    default:
      return say(otherwise);
  }
}

/** The name the server gave the file. */
export const fileNameOf = (disposition: string | null): string =>
  /filename="([^"]+)"/.exec(disposition ?? "")?.[1] ?? "flamingo-audit.csv";
