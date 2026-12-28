import type { Prisma, Db, Tx } from "@waldo/db";

/**
 * The audit log as its viewer reads it (EPIC-07/D12, D13, D14). Read-only:
 * the viewer serves no write on `AuditEntry` (DEC-0018). Pages are keyset
 * reads, newest first, on the `(at)`, `(actorId, at)` and `(action, at)`
 * indexes.
 */

/** The filters of D13, the dates already turned into instants `[start, end)`. */
export interface AuditFilter {
  start: Date;
  end: Date;
  actorId?: string;
  /** `undefined` for every action; an empty list matches nothing. */
  actions?: readonly string[];
  entityType?: string;
  entityId?: string;
  outcome?: "success" | "denied" | "failure";
  category?: "mutation" | "security" | "system";
}

/** The last entry of the page before, as the cursor names it. */
export interface AuditPosition {
  at: Date;
  id: bigint;
}

const ENTRY_SELECT = {
  id: true,
  at: true,
  actorId: true,
  actorLabel: true,
  action: true,
  entityType: true,
  entityId: true,
  reason: true,
  category: true,
  outcome: true,
  severity: true,
  actor: { select: { id: true, name: true } },
} as const satisfies Prisma.AuditEntrySelect;

const DETAIL_SELECT = {
  ...ENTRY_SELECT,
  before: true,
  after: true,
  metadata: true,
  requestId: true,
  ipAddress: true,
  userAgent: true,
} as const satisfies Prisma.AuditEntrySelect;

/** An entry as the list shows it. */
export type AuditEntryRow = Prisma.AuditEntryGetPayload<{ select: typeof ENTRY_SELECT }>;
/** An entry with its values and the request's facts. */
export type AuditDetailRow = Prisma.AuditEntryGetPayload<{ select: typeof DETAIL_SELECT }>;

/** D13's filters, all ANDed; `after` keeps the entries older than the page before (D12). */
function whereOf(filter: AuditFilter, after?: AuditPosition): Prisma.AuditEntryWhereInput {
  const and: Prisma.AuditEntryWhereInput[] = [{ at: { gte: filter.start, lt: filter.end } }];
  if (filter.actorId !== undefined) and.push({ actorId: filter.actorId });
  if (filter.actions !== undefined) and.push({ action: { in: [...filter.actions] } });
  if (filter.entityType !== undefined) and.push({ entityType: filter.entityType });
  if (filter.entityId !== undefined) and.push({ entityId: filter.entityId });
  if (filter.outcome !== undefined) and.push({ outcome: filter.outcome });
  if (filter.category !== undefined) and.push({ category: filter.category });
  if (after) {
    and.push({ OR: [{ at: { lt: after.at } }, { at: after.at, id: { lt: after.id } }] });
  }
  return { AND: and };
}

/** The order of D12: `at` descending, then id descending, so it is total. */
const NEWEST_FIRST = [
  { at: "desc" },
  { id: "desc" },
] as const satisfies readonly Prisma.AuditEntryOrderByWithRelationInput[];

/** Up to `take` entries matching `filter` after `after`, newest first. */
export function listedEntries(
  db: Db | Tx,
  filter: AuditFilter,
  after: AuditPosition | undefined,
  take: number,
): Promise<AuditEntryRow[]> {
  return db.auditEntry.findMany({
    where: whereOf(filter, after),
    orderBy: [...NEWEST_FIRST],
    take,
    select: ENTRY_SELECT,
  });
}

/** Up to `take` entries matching `filter`, newest first, with their values, for the export. */
export function exportedEntries(
  db: Db | Tx,
  filter: AuditFilter,
  take: number,
): Promise<AuditDetailRow[]> {
  return db.auditEntry.findMany({
    where: whereOf(filter),
    orderBy: [...NEWEST_FIRST],
    take,
    select: DETAIL_SELECT,
  });
}

/** One entry with its values, or `null`. */
export function entryDetail(db: Db | Tx, id: bigint): Promise<AuditDetailRow | null> {
  return db.auditEntry.findUnique({ where: { id }, select: DETAIL_SELECT });
}

/** Every account, deactivated ones included, by name then id (D13's staff filter). */
export function auditAccounts(
  db: Db | Tx,
): Promise<{ id: string; name: string; banned: boolean }[]> {
  return db.user.findMany({
    select: { id: true, name: true, banned: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}
