import { diffAuditValues, type AuditDiff, type AuditJson } from "@waldo/audit";
import {
  MAX_EXPORT_ROWS,
  REPORT_PAGE_SIZE,
  type AuditAction,
  type AuditActors,
  type AuditEntityType,
  type AuditEntryDetail,
  type AuditEntryView,
  type AuditExportQuery,
  type AuditList,
  type AuditListQuery,
  type CsvExport,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { actionFilter, groupOfAction } from "../domain/audit-groups";
import { instant, plain, type CsvCell } from "../domain/csv";
import { decodeCursor, encodeCursor, type AuditKey } from "../domain/cursor";
import { instantsOf, localDateAt, rangeRefusal, type DateRange } from "../domain/dates";
import {
  auditAccounts,
  entryDetail,
  exportedEntries,
  listedEntries,
  type AuditDetailRow,
  type AuditEntryRow,
  type AuditFilter,
} from "../repositories/audit-log";
import { reportSettings } from "../repositories/days";
import { BAD_CURSOR, csvAnswer, readReport, VIEW_AUDIT } from "./shared";

/**
 * The audit log viewer and its export (FEATURE-0706, EPIC-07/D12 to D14):
 * `staff.audit.view`, which the `reporting` flag does not switch off (D2).
 * Read only: reading the log is not audited, and nothing here writes but
 * the export's `report.exported`. Values are shown as they were stored,
 * already redacted (`AUDIT_REDACTED_KEYS`): nothing is redacted again.
 */

/** The largest id `AuditEntry.id` (a Postgres `bigint`) can hold. */
const MAX_ENTRY_ID = 2n ** 63n - 1n;

const NO_SUCH_ENTRY: DomainError = { code: "not_found", message: "No such audit entry" };

type AuditQuery = AuditExportQuery | AuditListQuery;

/**
 * The query's dates, each missing end the venue's current calendar date
 * (D13; the audit log is dated by the calendar, D3), checked by D3's rules.
 */
async function rangeOf(
  ctx: Pick<Ctx, "clock">,
  tx: Tx,
  query: AuditQuery,
): Promise<Result<{ range: DateRange; timezone: string }, DomainError>> {
  const { timezone } = await reportSettings(tx);
  const today = localDateAt(ctx.clock.now(), timezone);
  const range = { from: query.from ?? today, to: query.to ?? today };
  const refusal = rangeRefusal(range);
  return refusal ? err(refusal) : ok({ range, timezone });
}

/** D13's filters on the range's instants. */
function filterOf(query: AuditQuery, range: DateRange, timezone: string): AuditFilter {
  const { start, end } = instantsOf(range, timezone);
  return {
    start,
    end,
    actorId: query.actorId,
    actions: actionFilter(query.group, query.actions),
    entityType: query.entityType,
    entityId: query.entityId,
    outcome: query.outcome,
    category: query.category,
  };
}

/** An entry as the list shows it (D13). */
function entryView(row: AuditEntryRow): AuditEntryView {
  return {
    id: row.id.toString(),
    at: row.at.toISOString(),
    actor: row.actor ? { id: row.actor.id, name: row.actor.name } : null,
    actorLabel: row.actorLabel,
    // Stored strings of the vocabulary in `@waldo/audit` (ARCH-006 §7).
    action: row.action as AuditAction,
    entityType: row.entityType as AuditEntityType,
    entityId: row.entityId,
    reason: row.reason,
    category: row.category,
    outcome: row.outcome,
    severity: row.severity,
  };
}

/** A stored JSON column as it is: already redacted when written. */
const stored = (value: unknown): AuditJson | null => (value ?? null) as AuditJson | null;

/** What changed between the stored `before` and `after` (ARCH-006 §7). */
const changesOf = (row: AuditDetailRow): AuditDiff =>
  diffAuditValues(stored(row.before), stored(row.after));

/**
 * `GET /audit` (D12, D13; spec "Filter by staff member", "Money changes",
 * "History of one record"): one page of 50 entries matching every filter,
 * newest first, then id descending, with the cursor of the next page.
 */
export async function listAuditEntries(
  ctx: Ctx,
  query: AuditListQuery,
): Promise<Result<AuditList, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_AUDIT);
  let after: AuditKey | undefined;
  if (query.cursor !== undefined) {
    const key = decodeCursor("audit", query.cursor);
    if (!key) return err(BAD_CURSOR);
    after = key;
  }
  return readReport(ctx, async (tx) => {
    const dated = await rangeOf(ctx, tx, query);
    if (!dated.ok) return dated;
    const { range, timezone } = dated.value;
    const rows = await listedEntries(
      tx,
      filterOf(query, range, timezone),
      after && { at: after.at, id: BigInt(after.id) },
      REPORT_PAGE_SIZE + 1,
    );
    const page = rows.slice(0, REPORT_PAGE_SIZE);
    const last = page.at(-1);
    return ok({
      entries: page.map(entryView),
      nextCursor:
        rows.length > REPORT_PAGE_SIZE && last
          ? encodeCursor("audit", { at: last.at, id: last.id.toString() })
          : null,
    });
  });
}

/**
 * `GET /audit/{id}` (D13): the entry with `before`, `after`, their
 * `changes`, `metadata` and the request's facts, as stored. An id that names
 * no entry is `not_found`.
 */
export async function auditEntry(
  ctx: Ctx,
  id: string,
): Promise<Result<AuditEntryDetail, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_AUDIT);
  if (!/^\d{1,19}$/.test(id) || BigInt(id) > MAX_ENTRY_ID) return err(NO_SUCH_ENTRY);
  return readReport(ctx, async (tx) => {
    const row = await entryDetail(tx, BigInt(id));
    if (!row) return err(NO_SUCH_ENTRY);
    return ok({
      ...entryView(row),
      before: stored(row.before),
      after: stored(row.after),
      changes: changesOf(row),
      metadata: stored(row.metadata),
      requestId: row.requestId,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
    });
  });
}

/**
 * `GET /audit/actors` (D13): every account, deactivated ones marked, by
 * name, so a role holding only `staff.audit.view` can filter by staff
 * member without `staff.account.manage`.
 */
export async function auditActors(ctx: Ctx): Promise<Result<AuditActors, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_AUDIT);
  return readReport(ctx, async (tx) => {
    const accounts = await auditAccounts(tx);
    return ok({
      actors: accounts.map(({ id, name, banned }) => ({ id, name, deactivated: banned })),
    });
  });
}

// ── The export (D14) ──────────────────────────────────────────────────────

/** One JSON value for the changes column. */
const shown = (value: AuditJson | null): string => JSON.stringify(value);

/** `changes` as one line of text: "role: "waiter" → "cashier"; note: added "late"". */
export function changesText(diff: AuditDiff): string {
  const parts = diff.changes.map(({ path, before, after, kind }) => {
    const field = path === "" ? "value" : path;
    if (kind === "added") return `${field}: added ${shown(after)}`;
    if (kind === "removed") return `${field}: removed ${shown(before)}`;
    return `${field}: ${shown(before)} → ${shown(after)}`;
  });
  if (diff.truncated) parts.push("…");
  return parts.join("; ");
}

const EXPORT_HEADER = [
  "Entry",
  "At",
  "Staff member",
  "Staff id",
  "Actor label",
  "Action",
  "Group",
  "Record type",
  "Record id",
  "Reason",
  "Category",
  "Outcome",
  "Severity",
  "Changes",
  "Details",
  "Request id",
  "IP address",
  "User agent",
] as const;

/** One entry as an export row: everything but `before` and `after`, with `changes` as text (D14). */
function exportRow(row: AuditDetailRow, timezone: string): CsvCell[] {
  const metadata = stored(row.metadata);
  return [
    plain(row.id.toString()),
    instant(row.at, timezone),
    // Text people typed, or that came with a request, is escaped as a formula would be.
    row.actor?.name,
    row.actorId === null ? null : plain(row.actorId),
    row.actorLabel,
    row.action,
    groupOfAction(row.action) ?? null,
    row.entityType,
    row.entityId,
    row.reason,
    plain(row.category),
    plain(row.outcome),
    plain(row.severity),
    changesText(changesOf(row)),
    metadata === null ? null : JSON.stringify(metadata),
    row.requestId,
    row.ipAddress,
    row.userAgent,
  ];
}

/** The filters `report.exported` records, those given and the dates filled in. */
function exportFilters(query: AuditExportQuery, range: DateRange): { [key: string]: AuditJson } {
  const filters: { [key: string]: AuditJson } = { from: range.from, to: range.to };
  const given = {
    actorId: query.actorId,
    group: query.group,
    actions: query.actions ? [...query.actions] : undefined,
    entityType: query.entityType,
    entityId: query.entityId,
    outcome: query.outcome,
    category: query.category,
  };
  for (const [key, value] of Object.entries(given)) if (value !== undefined) filters[key] = value;
  return filters;
}

/**
 * `GET /audit/export` (D14; spec "Too many rows", "Export is recorded"): the
 * list's filters without the cursor, one row per entry, newest first, at
 * most 10,000 rows. Writes `report.exported` (`entityId` `audit`) at once,
 * after the read-only snapshot.
 */
export async function exportAuditEntries(
  ctx: Ctx,
  query: AuditExportQuery,
): Promise<Result<CsvExport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_AUDIT);
  const read = await readReport(ctx, async (tx) => {
    const dated = await rangeOf(ctx, tx, query);
    if (!dated.ok) return dated;
    const { range, timezone } = dated.value;
    const rows = await exportedEntries(tx, filterOf(query, range, timezone), MAX_EXPORT_ROWS + 1);
    return ok({ range, rows: rows.map((row) => exportRow(row, timezone)) });
  });
  if (!read.ok) return read;
  const { range, rows } = read.value;
  return csvAnswer(ctx, "audit", range, exportFilters(query, range), EXPORT_HEADER, rows);
}
