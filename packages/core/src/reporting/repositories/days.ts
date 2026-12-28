import { Prisma, type Db, type Tx } from "@waldo/db";
import type { DateRange, LocalDate } from "../domain/dates";

/**
 * Business days as the reports read them (EPIC-07/D3, D6). Read-only:
 * reporting writes no row but its export entries.
 */

/** The venue's zone when `VenueSettings` has no row yet (its column default). */
const DEFAULT_TIME_ZONE = "Africa/Addis_Ababa";
/** `VenueSettings.lateTicketMinutes`' column default. */
const DEFAULT_LATE_TICKET_MINUTES = 15;

/** A business day with its date as "YYYY-MM-DD". */
export interface ReportDay {
  id: string;
  number: number;
  businessDate: LocalDate;
  status: "open" | "closed";
  openingFloat: number;
  openedAt: Date;
  closedAt: Date | null;
  /** Filled at close (EPIC-04/D7). */
  expectedCash: number | null;
}

const DAY_SELECT = {
  id: true,
  number: true,
  businessDate: true,
  status: true,
  openingFloat: true,
  openedAt: true,
  closedAt: true,
  expectedCash: true,
} as const satisfies Prisma.BusinessDaySelect;
type DayRow = Prisma.BusinessDayGetPayload<{ select: typeof DAY_SELECT }>;

/** A `@db.Date` read as midnight UTC: its UTC date is the stored date. */
const dateOf = (value: Date): LocalDate => value.toISOString().slice(0, 10);
const dbDate = (date: LocalDate): Date => new Date(`${date}T00:00:00.000Z`);

const toDay = (row: DayRow): ReportDay => ({ ...row, businessDate: dateOf(row.businessDate) });

/** The venue's settings the reports use: its zone and when a ticket is late. */
export async function reportSettings(
  db: Db | Tx,
): Promise<{ timezone: string; lateTicketMinutes: number }> {
  const row = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, lateTicketMinutes: true },
  });
  return {
    timezone: row?.timezone ?? DEFAULT_TIME_ZONE,
    lateTicketMinutes: row?.lateTicketMinutes ?? DEFAULT_LATE_TICKET_MINUTES,
  };
}

/** The open business day, or `null` (at most one, `business_day_one_open`). */
export async function openReportDay(db: Db | Tx): Promise<ReportDay | null> {
  const row = await db.businessDay.findFirst({ where: { status: "open" }, select: DAY_SELECT });
  return row ? toDay(row) : null;
}

/**
 * The dashboard's day (D6): the open business day; with none open, the most
 * recently closed one; `null` before any day exists.
 */
export async function dashboardDay(db: Db | Tx): Promise<ReportDay | null> {
  const open = await openReportDay(db);
  if (open) return open;
  const closed = await db.businessDay.findFirst({
    where: { status: "closed" },
    orderBy: [{ closedAt: "desc" }, { number: "desc" }],
    select: DAY_SELECT,
  });
  return closed ? toDay(closed) : null;
}

/**
 * Every business day whose `businessDate` is in the range, oldest first
 * (D3): two days opened on one date are both on it.
 */
export async function daysInRange(db: Db | Tx, range: DateRange): Promise<ReportDay[]> {
  const rows = await db.businessDay.findMany({
    where: { businessDate: { gte: dbDate(range.from), lte: dbDate(range.to) } },
    orderBy: [{ businessDate: "asc" }, { number: "asc" }],
    select: DAY_SELECT,
  });
  return rows.map(toDay);
}

/** Whether the open day is in the range, so its figures can still change (D3's `includesOpenDay`). */
export async function rangeIncludesOpenDay(db: Db | Tx, range: DateRange): Promise<boolean> {
  const count = await db.businessDay.count({
    where: { status: "open", businessDate: { gte: dbDate(range.from), lte: dbDate(range.to) } },
  });
  return count > 0;
}
