import { z } from "zod";
import {
  auditActionGroupSchema,
  auditActionSchema,
  auditEntityTypeSchema,
  AUDIT_ACTIONS,
  type AuditAction,
} from "./audit";
import { paymentMethodSchema } from "./billing";

/**
 * Reports and the audit log viewer (EPIC-07: reporting spec; design.md D3
 * to D16). Every answer is read-only. Money is integer santim (DEC-0021);
 * dates are the venue's local dates, "YYYY-MM-DD", and a range's `from` and
 * `to` are both inclusive (D3). There is no signal and no notification kind.
 */

const id = z.uuid();
const when = z.iso.datetime({ offset: true });
const santim = z.int();
const count = z.int().nonnegative();
/** A local date, "YYYY-MM-DD", that exists on the calendar. */
const localDate = z.iso.date("Enter a date as YYYY-MM-DD");
const person = z.object({ id: z.uuid(), name: z.string() });

// ── Ranges (D3, D16) ──────────────────────────────────────────────────────

/** The longest range a report or the audit log reads, in days, both ends counted (D3). */
export const MAX_RANGE_DAYS = 366;
/** The most rows one export writes (D14). */
export const MAX_EXPORT_ROWS = 10_000;
/** One page of the exceptions list and the audit log (D12). */
export const REPORT_PAGE_SIZE = 50;

/** What staff are told for each refusal of D16 that is not the guard's. */
export const REPORT_MESSAGES = {
  endBeforeStart: "The end date is before the start date",
  rangeTooLong: `Choose at most ${MAX_RANGE_DAYS} days`,
  badCursor: "This link to a page is no longer valid",
  tooManyRows: "Over 10,000 rows: choose a shorter range or a filter",
  timeout: "This report took too long. Choose a shorter range.",
  entityPair: "Give the record's type and its id together",
} as const;

/** "YYYY-MM-DD" naming a day on the calendar. */
function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** Days from `from` to `to`, both counted: one date is 1. */
function daysIn(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

type RangeIssueContext = {
  addIssue(issue: { code: "custom"; path: string[]; message: string; input: unknown }): void;
};

/**
 * D3's range rules on `to`: `from` after `to`, then more than 366 days.
 * Either end may be missing (the audit log's defaults), and then nothing is
 * checked here; the use case checks the range it fills in.
 */
function checkRange(value: { from?: string; to?: string }, ctx: RangeIssueContext): void {
  const { from, to } = value;
  // A bad date is its own field's issue; the range is checked between real ones.
  if (!from || !to || !isRealDate(from) || !isRealDate(to)) return;
  if (from > to) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: REPORT_MESSAGES.endBeforeStart,
      input: to,
    });
  } else if (daysIn(from, to) > MAX_RANGE_DAYS) {
    ctx.addIssue({
      code: "custom",
      path: ["to"],
      message: REPORT_MESSAGES.rangeTooLong,
      input: to,
    });
  }
}

/**
 * A comma-separated list of `values` in a query (`?kinds=discount,comp`),
 * read as the array; any other item refuses the whole field with `message`.
 * Repeats are dropped; an empty list is no filter.
 */
function listOf<T extends string>(values: readonly T[], message: string) {
  return z
    .string()
    .max(2000)
    .transform((text, ctx): T[] => {
      const items = text
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      if (items.some((item) => !(values as readonly string[]).includes(item))) {
        ctx.addIssue({ code: "custom", message, input: text });
        return z.NEVER;
      }
      return [...new Set(items)] as T[];
    });
}

const rangeShape = { from: localDate, to: localDate };

/** `?from=&to=`: the range of the revenue and tips reports and their exports (D3, D8, D10). */
export const reportRangeQuerySchema = z.object(rangeShape).superRefine(checkRange);
export type ReportRangeQuery = z.infer<typeof reportRangeQuerySchema>;

/** A range as an answer names it. */
const rangeSchema = z.object({ from: localDate, to: localDate });

// ── Money received (D9) ───────────────────────────────────────────────────

/** The methods money is received by: every payment method but `room` (D9). */
export const RECEIVED_METHODS = ["cash", "card", "telebirr", "cbe_birr", "mpesa"] as const;

/**
 * Money received by method: every payment of the range on bills and folios,
 * `room` left out, overpayments apart; and what was charged to rooms, which
 * is revenue but not money received (D9).
 */
export const moneyReceivedSchema = z
  .object({
    /** Every method of `RECEIVED_METHODS`, in that order, zero-filled; overpayments left out. */
    methods: z.array(
      z.object({ method: paymentMethodSchema, amount: santim, tips: santim, count }),
    ),
    overpayments: z.object({ amount: santim, tips: santim, count }),
    /** Σ `amount` of the counted `room` payments (D4). */
    chargedToRooms: z.object({ amount: santim, count }),
  })
  .meta({ id: "MoneyReceived" });
export type MoneyReceived = z.infer<typeof moneyReceivedSchema>;

// ── The dashboard (D6) ────────────────────────────────────────────────────

const stationCountsSchema = z.object({
  /** `queued`, `preparing` and `on_hold`. */
  waiting: count,
  /** Of `waiting`, approved longer ago than `lateTicketMinutes`. */
  late: count,
  ready: count,
});

/** `GET /reports/dashboard` (`reporting.dashboard.view`). */
export const dashboardSchema = z
  .object({
    /**
     * The open business day; with none open, the latest closed one (with its
     * close time) until the next opens; `null` before any day exists, when
     * every figure is 0.
     */
    day: z
      .object({
        id,
        number: z.int(),
        businessDate: localDate,
        status: z.enum(["open", "closed"]),
        openedAt: when,
        closedAt: when.nullable(),
      })
      .nullable(),
    money: z.object({
      /** Food and drink plus room nights (D4). */
      revenue: santim,
      foodAndDrink: santim,
      /** `bar` + `kitchen` = `foodAndDrink` (D5). */
      bar: santim,
      kitchen: santim,
      /** Room nights with `nightDate` the day's `businessDate`. */
      rooms: santim,
      tips: santim,
      /** The float plus the day's cash payments and their tips; for a closed day, as it was closed. */
      expectedCash: santim,
      received: moneyReceivedSchema,
    }),
    floor: z.object({
      openBills: count,
      openTabs: count,
      tablesOccupied: count,
      tablesTotal: count,
      roundsAwaiting: count,
      openCalls: count,
    }),
    stations: z.object({ bar: stationCountsSchema, kitchen: stationCountsSchema }),
    /** `null` while the `inn` module is off for the actor. */
    inn: z
      .object({
        roomsOccupied: count,
        roomsTotal: count,
        outOfOrder: count,
        arrivals: count,
        departures: count,
        overdue: count,
      })
      .nullable(),
    /** `null` while the `lounge` module is off for the actor. */
    lounge: z.object({ booked: count, late: count, seated: count, completed: count }).nullable(),
    needsYou: z.object({
      /** Adjustments `pending_approval`. */
      approvals: count,
      /** Payments waiting for review (EPIC-04/D10). */
      reviews: count,
    }),
    /** When the answer was read. */
    asOf: when,
  })
  .meta({ id: "Dashboard" });
export type DashboardView = z.infer<typeof dashboardSchema>;

// ── The revenue report (D8) ───────────────────────────────────────────────

/** A staff member as a report names them: the newest name, deactivated accounts included. */
const staffMemberSchema = z.object({
  id,
  name: z.string(),
  role: z.object({ key: z.string(), name: z.string() }),
  deactivated: z.boolean(),
});
export type ReportStaffMember = z.infer<typeof staffMemberSchema>;

/** `GET /reports/revenue?from=&to=` (`reporting.report.view`). */
export const revenueReportSchema = z
  .object({
    from: localDate,
    to: localDate,
    /** The open day is in the range: its figures change until it is closed (D3). */
    includesOpenDay: z.boolean(),
    /** `foodAndDrink.total` + `rooms.revenue`. */
    revenue: santim,
    /** `bar` + `kitchen` = `total` (D5). */
    foodAndDrink: z.object({ total: santim, bar: santim, kitchen: santim }),
    rooms: z.object({
      revenue: santim,
      nights: count,
      /** `revenue` ÷ `nights`, rounded to the santim; 0 with no night. */
      averageRate: santim,
    }),
    /** Largest first. */
    byOwner: z.array(z.object({ owner: staffMemberSchema, amount: santim })),
    /** Largest first; tabs never moved to a table are under "Tabs", with no `id`. */
    bySection: z.array(
      z.object({ id: id.nullable(), name: z.string(), removed: z.boolean(), amount: santim }),
    ),
    /** Every date of the range, oldest first, zero-filled. */
    byDay: z.array(z.object({ date: localDate, bar: santim, kitchen: santim, rooms: santim })),
    /** The same-length range just before, with its revenue. */
    previous: rangeSchema.extend({ revenue: santim }),
    /** The 10 items with the most units, each named by its newest `itemName` (D5). */
    bestSellers: z.array(
      z.object({ menuItemId: id, name: z.string(), units: count, amount: santim }),
    ),
    received: moneyReceivedSchema,
  })
  .meta({ id: "RevenueReport" });
export type RevenueReport = z.infer<typeof revenueReportSchema>;

// ── The tips report (D10) ─────────────────────────────────────────────────

/** `GET /reports/tips?from=&to=` (`reporting.report.view`). */
export const tipsReportSchema = z
  .object({
    from: localDate,
    to: localDate,
    includesOpenDay: z.boolean(),
    total: santim,
    /** Every owner of a paid bill in the range: by tips, largest first, then by name. */
    owners: z.array(
      z.object({ owner: staffMemberSchema, tips: santim, cashTips: santim, paidBills: count }),
    ),
  })
  .meta({ id: "TipsReport" });
export type TipsReport = z.infer<typeof tipsReportSchema>;

// ── The exceptions report (D11, D12) ──────────────────────────────────────

/** The kinds of D11, in the report's order. */
export const EXCEPTION_KINDS = [
  "discount",
  "comp",
  "void",
  "rejected_round",
  "manual_payment",
  "overpayment",
  "cash_difference",
  "folio_reversal",
] as const;
export const exceptionKindSchema = z.enum(EXCEPTION_KINDS).meta({ id: "ExceptionKind" });
export type ExceptionKind = z.infer<typeof exceptionKindSchema>;

const exceptionsShape = {
  ...rangeShape,
  /** Comma-separated kinds; all when left out (D11). */
  kinds: listOf(EXCEPTION_KINDS, "Choose kinds from the list").optional(),
  /** Only the rows whose staff member this is. */
  staffId: z.uuid("Choose a staff member").optional(),
};

/** `GET /reports/exceptions/export?from=&to=&kinds=&staffId=` (D14): the list's filters, no cursor. */
export const exceptionsExportQuerySchema = z.object(exceptionsShape).superRefine(checkRange);
export type ExceptionsExportQuery = z.infer<typeof exceptionsExportQuerySchema>;

/** `GET /reports/exceptions?from=&to=&kinds=&staffId=&cursor=` (`reporting.report.view`). */
export const exceptionsQuerySchema = z
  .object({
    ...exceptionsShape,
    /** The `nextCursor` of the page before, with the same filters (D12). */
    cursor: z.string().max(500).optional(),
  })
  .superRefine(checkRange);
export type ExceptionsQuery = z.infer<typeof exceptionsQuerySchema>;

/**
 * One exception (D11). The common fields first; then each kind's own,
 * `null` where the kind has none.
 */
export const exceptionSchema = z
  .object({
    /** Unique within its kind: the adjustment, bill, entry, payment, day or line id. */
    id: z.string(),
    kind: exceptionKindSchema,
    /** Its date by D3. */
    date: localDate,
    at: when,
    staff: person.nullable(),
    /** `null` for a rejected round; signed for a cash difference (negative is short). */
    amount: santim.nullable(),
    reason: z.string().nullable(),
    /** The bill's (`billLabel`) or the folio's (`folioLabel`) label. */
    label: z.string().nullable(),
    billId: id.nullable(),
    folioId: id.nullable(),
    /** Discount, comp: the line's item for a line adjustment. */
    item: z.string().nullable(),
    /** Discount, comp: who approved one that waited for approval. */
    approvedBy: person.nullable(),
    /** Void, rejected round: the bill's owner. */
    owner: person.nullable(),
    /** Rejected round: its number on the bill, and the rejection's note. */
    roundNumber: z.int().nullable(),
    note: z.string().nullable(),
    /** Manual payment, overpayment: method, reference and review. */
    method: paymentMethodSchema.nullable(),
    reference: z.string().nullable(),
    reviewedBy: person.nullable(),
    reviewedAt: when.nullable(),
    /** Cash difference: the day's expected and counted cash. */
    expectedCash: santim.nullable(),
    countedCash: santim.nullable(),
    /** Folio reversal: the line reversed, and the room a moved charge went to. */
    reversedKind: z.enum(["night", "room_charge"]).nullable(),
    movedTo: z.string().nullable(),
  })
  .meta({ id: "Exception" });
export type ExceptionView = z.infer<typeof exceptionSchema>;

export const exceptionsReportSchema = z
  .object({
    from: localDate,
    to: localDate,
    includesOpenDay: z.boolean(),
    /** Newest first, then kind, then id descending; 50 a page (D12). */
    exceptions: z.array(exceptionSchema),
    /** Every kind of the filter, in `EXCEPTION_KINDS` order, for the whole range: not paged. */
    totals: z.array(z.object({ kind: exceptionKindSchema, count, amount: santim })),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "ExceptionsReport" });
export type ExceptionsReport = z.infer<typeof exceptionsReportSchema>;

// ── The audit log viewer (D13) ────────────────────────────────────────────

const AUDIT_OUTCOME_VALUES = ["success", "denied", "failure"] as const;
const AUDIT_CATEGORY_VALUES = ["mutation", "security", "system"] as const;
const AUDIT_SEVERITY_VALUES = ["info", "warning", "error", "critical"] as const;
export const auditOutcomeSchema = z.enum(AUDIT_OUTCOME_VALUES).meta({ id: "AuditOutcome" });
export const auditCategorySchema = z.enum(AUDIT_CATEGORY_VALUES).meta({ id: "AuditCategory" });
export const auditSeveritySchema = z.enum(AUDIT_SEVERITY_VALUES).meta({ id: "AuditSeverity" });

const auditShape = {
  /** Local calendar dates of `at` (D3); both default to the current local date. */
  from: localDate.optional(),
  to: localDate.optional(),
  actorId: z.uuid("Choose a staff member").optional(),
  group: auditActionGroupSchema.optional(),
  /** Comma-separated actions of `AUDIT_ACTIONS`. */
  actions: listOf<AuditAction>(AUDIT_ACTIONS, "Choose actions from the list").optional(),
  /** With `entityId`, one record's history. */
  entityType: auditEntityTypeSchema.optional(),
  entityId: z.string().trim().min(1).max(200).optional(),
  /** `denied` lists refused requests and failed sign-ins. */
  outcome: auditOutcomeSchema.optional(),
  category: auditCategorySchema.optional(),
};

function checkAuditQuery(
  value: { from?: string; to?: string; entityType?: string; entityId?: string },
  ctx: RangeIssueContext,
): void {
  checkRange(value, ctx);
  if ((value.entityType === undefined) !== (value.entityId === undefined)) {
    ctx.addIssue({
      code: "custom",
      path: ["entityId"],
      message: REPORT_MESSAGES.entityPair,
      input: value.entityId,
    });
  }
}

/** `GET /audit/export` (`staff.audit.view`, D14): the list's filters, no cursor. */
export const auditExportQuerySchema = z.object(auditShape).superRefine(checkAuditQuery);
export type AuditExportQuery = z.infer<typeof auditExportQuerySchema>;

/** `GET /audit?from=&to=&actorId=&group=&actions=&entityType=&entityId=&outcome=&category=&cursor=`. */
export const auditListQuerySchema = z
  .object({ ...auditShape, cursor: z.string().max(500).optional() })
  .superRefine(checkAuditQuery);
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

/** One audit entry as the list shows it (D13). */
export const auditEntrySchema = z
  .object({
    /** The `BigInt` id as a string. */
    id: z.string(),
    at: when,
    /** `null` with `actorLabel`, such as the email typed at a failed sign-in. */
    actor: person.nullable(),
    actorLabel: z.string().nullable(),
    action: auditActionSchema,
    entityType: auditEntityTypeSchema,
    entityId: z.string().nullable(),
    reason: z.string().nullable(),
    category: auditCategorySchema,
    outcome: auditOutcomeSchema,
    severity: auditSeveritySchema,
  })
  .meta({ id: "AuditEntry" });
export type AuditEntryView = z.infer<typeof auditEntrySchema>;

export const auditListSchema = z
  .object({
    /** Newest first, then id descending; 50 a page (D12). */
    entries: z.array(auditEntrySchema),
    nextCursor: z.string().nullable(),
  })
  .meta({ id: "AuditList" });
export type AuditList = z.infer<typeof auditListSchema>;

/** A JSON value as it was stored, already redacted (`AUDIT_REDACTED_KEYS`). */
const storedJson = z.unknown().nullable();

/** `GET /audit/{id}`: the entry with its values and the request's facts. */
export const auditEntryDetailSchema = auditEntrySchema
  .extend({
    before: storedJson,
    after: storedJson,
    /** `diffAuditValues` of `before` and `after` (ARCH-006 §7). */
    changes: z.object({
      changes: z.array(
        z.object({
          path: z.string(),
          before: storedJson,
          after: storedJson,
          kind: z.enum(["added", "removed", "changed"]),
        }),
      ),
      truncated: z.boolean(),
    }),
    metadata: storedJson,
    requestId: z.string().nullable(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable(),
  })
  .meta({ id: "AuditEntryDetail" });
export type AuditEntryDetail = z.infer<typeof auditEntryDetailSchema>;

/** `GET /audit/{id}`: the id is the entry's `BigInt`, in digits. */
export const auditEntryParamSchema = z.object({
  id: z.string().regex(/^\d{1,19}$/, "No such entry"),
});

/** `GET /audit/actors`: every account, deactivated ones marked, by name (D13). */
export const auditActorsSchema = z
  .object({
    actors: z.array(z.object({ id, name: z.string(), deactivated: z.boolean() })),
  })
  .meta({ id: "AuditActors" });
export type AuditActors = z.infer<typeof auditActorsSchema>;

// ── Exports (D14) ─────────────────────────────────────────────────────────

/** The keys of the exportable reports, as `report.exported` names them (`entityId`). */
export const REPORT_KEYS = ["revenue", "tips", "exceptions", "audit"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

/**
 * A CSV export as a use case hands it to the API, which answers it as
 * `text/csv; charset=utf-8` with a byte-order mark and this file name. Not
 * a JSON body, so it has no schema.
 */
export interface CsvExport {
  /** `flamingo-revenue-2026-12-01-to-2026-12-07.csv`. */
  filename: string;
  /** The rows, CRLF-separated, without the byte-order mark. */
  content: string;
  /** Rows written, the header not counted. */
  rows: number;
}
