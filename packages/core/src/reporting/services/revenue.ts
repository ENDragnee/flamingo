import {
  RECEIVED_METHODS,
  type CsvExport,
  type ReportRangeQuery,
  type RevenueReport,
} from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { money, plain, type CsvCell } from "../domain/csv";
import { datesOf, previousRange, rangeRefusal, type DateRange } from "../domain/dates";
import { rangeIncludesOpenDay } from "../repositories/days";
import { moneyReceived } from "../repositories/money";
import {
  amountsByOwner,
  amountsBySection,
  allocatedTotals,
  countedByDate,
  lineShares,
  receivedByDate,
  revenueTotal,
  roomNightsByDate,
  stationsByDate,
  type LineShare,
} from "../repositories/revenue";
import { csvAnswer, readReport, VIEW_REPORTS } from "./shared";

/**
 * The revenue report and its export (EPIC-07/D4, D5, D8, D9, D14):
 * food and drink split into bar and kitchen, room nights, by owner, section
 * and day, the period before, the best sellers and money received, for a
 * range of business dates, read in one snapshot (D1).
 */

/** How many best sellers the report lists (D5). */
const BEST_SELLERS = 10;
/** The "Tabs" bucket of `bySection`: bills never moved to a table (D5). */
const TABS = "Tabs";

/** The range of a query, refused as D3 says even when the route did not check it. */
function rangeOf(query: ReportRangeQuery): Result<DateRange, DomainError> {
  const range = { from: query.from, to: query.to };
  const refusal = rangeRefusal(range);
  return refusal ? err(refusal) : ok(range);
}

/** `revenue` ÷ `nights`, rounded to the santim; 0 with no night (D8). */
const averageRate = (revenue: number, nights: number): number =>
  nights > 0 ? Math.round(revenue / nights) : 0;

/** The report inside the snapshot, one query after another (D1). */
async function readRevenue(tx: Tx, range: DateRange): Promise<RevenueReport> {
  const filter = { range };
  const includesOpenDay = await rangeIncludesOpenDay(tx, range);
  const counted = await countedByDate(tx, filter);
  // The station split once, for `byDay` and the best sellers (D15).
  const { stations, sellers } = await allocatedTotals(tx, filter, BEST_SELLERS);
  const nights = await roomNightsByDate(tx, range);
  const owners = await amountsByOwner(tx, filter);
  const sections = await amountsBySection(tx, filter);
  const received = await moneyReceived(tx, filter);
  const before = previousRange(range);
  const previousRevenue = await revenueTotal(tx, before);

  const foodAndDrink = counted.reduce((sum, row) => sum + row.amount, 0);
  const bar = stations.reduce((sum, row) => sum + row.bar, 0);
  const kitchen = stations.reduce((sum, row) => sum + row.kitchen, 0);
  const roomRevenue = nights.reduce((sum, row) => sum + row.amount, 0);
  const nightsSold = nights.reduce((sum, row) => sum + row.nights, 0);

  return {
    from: range.from,
    to: range.to,
    includesOpenDay,
    revenue: foodAndDrink + roomRevenue,
    foodAndDrink: { total: foodAndDrink, bar, kitchen },
    rooms: {
      revenue: roomRevenue,
      nights: nightsSold,
      averageRate: averageRate(roomRevenue, nightsSold),
    },
    byOwner: owners.map((owner) => ({
      owner: {
        id: owner.id,
        name: owner.name,
        role: { key: owner.roleKey, name: owner.roleName },
        deactivated: owner.deactivated,
      },
      amount: owner.amount,
    })),
    bySection: sections.map((section) => ({
      id: section.id,
      name: section.id === null ? TABS : (section.name ?? ""),
      removed: section.removed,
      amount: section.amount,
    })),
    byDay: datesOf(range).map((date) => {
      const station = stations.find((row) => row.date === date);
      return {
        date,
        bar: station?.bar ?? 0,
        kitchen: station?.kitchen ?? 0,
        rooms: nights.find((row) => row.date === date)?.amount ?? 0,
      };
    }),
    previous: { ...before, revenue: previousRevenue },
    bestSellers: sellers,
    received,
  };
}

/**
 * `GET /reports/revenue?from=&to=` (D8, `reporting.report.view`): the
 * range's revenue with bar, kitchen and rooms, by owner, by section with
 * "Tabs", every date of the range, the same-length range before, the best
 * sellers, money received by method, and whether the open day is in it.
 */
export async function revenueReport(
  ctx: Ctx,
  query: ReportRangeQuery,
): Promise<Result<RevenueReport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REPORTS);
  const range = rangeOf(query);
  if (!range.ok) return range;
  return readReport(ctx, async (tx) => ok(await readRevenue(tx, range.value)));
}

/** The export's columns (D14): one row per date of the range. */
const RECEIVED_LABELS: Record<(typeof RECEIVED_METHODS)[number], string> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
};
const REVENUE_CSV_HEADER = [
  "Date",
  "Bar",
  "Kitchen",
  "Food and drink",
  "Room nights",
  "Revenue",
  "Tips",
  ...RECEIVED_METHODS.map((method) => RECEIVED_LABELS[method]),
  "Charged to rooms",
] as const;

/** The export's rows inside the snapshot: the report's `byDay` with each date's tips and money received. */
async function readRevenueRows(tx: Tx, range: DateRange): Promise<CsvCell[][]> {
  const filter = { range };
  const counted = await countedByDate(tx, filter);
  const stations = await stationsByDate(tx, filter);
  const nights = await roomNightsByDate(tx, range);
  const received = await receivedByDate(tx, filter);
  return datesOf(range).map((date) => {
    const day = counted.find((row) => row.date === date);
    const station = stations.find((row) => row.date === date);
    const foodAndDrink = day?.amount ?? 0;
    const rooms = nights.find((row) => row.date === date)?.amount ?? 0;
    const receivedBy = (method: string) =>
      received.find((row) => row.date === date && row.method === method)?.amount ?? 0;
    return [
      plain(date),
      money(station?.bar ?? 0),
      money(station?.kitchen ?? 0),
      money(foodAndDrink),
      money(rooms),
      money(foodAndDrink + rooms),
      money(day?.tips ?? 0),
      ...RECEIVED_METHODS.map((method) => money(receivedBy(method))),
      money(receivedBy("room")),
    ];
  });
}

/**
 * `GET /reports/revenue/export?from=&to=` (D14, `reporting.report.view`):
 * one row per date with bar, kitchen, food and drink, room nights,
 * revenue, tips, each received method and charged to rooms, adding up to
 * the report. Records `report.exported` (`revenue`) with the range and the
 * row count.
 */
export async function exportRevenueCsv(
  ctx: Ctx,
  query: ReportRangeQuery,
): Promise<Result<CsvExport, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_REPORTS);
  const range = rangeOf(query);
  if (!range.ok) return range;
  const rows = await readReport(ctx, async (tx) => ok(await readRevenueRows(tx, range.value)));
  if (!rows.ok) return rows;
  // After the read-only snapshot: the export's audit entry is a write (D14).
  return csvAnswer(
    ctx,
    "revenue",
    range.value,
    { from: range.value.from, to: range.value.to },
    REVENUE_CSV_HEADER,
    rows.value,
  );
}

/**
 * Each counted line's share of its bill as the report's SQL splits it
 * (D5), for the check that it equals `allocate`. Read-only, no permission:
 * it is not served.
 */
export function revenueLineShares(db: Db | Tx, range: DateRange): Promise<LineShare[]> {
  return lineShares(db, { range });
}
