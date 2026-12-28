import { MODULES } from "@waldo/capabilities";
import { RECEIVED_METHODS, type DashboardView, type MoneyReceived } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { dateOf, dbDate, isArriving, isDueOut, isOverdue, localDay as innDayAt } from "../../inn";
import { isLate, listViewOf, localDay as loungeDayAt } from "../../lounge";
import { allocate } from "../domain/allocation";
import {
  boardBookings,
  floorCounts,
  innTimes,
  liveRooms,
  stationCounts,
  stationLines,
  todayCandidates,
  type StationLine,
} from "../repositories/dashboard";
import { dashboardDay, reportSettings, type ReportDay } from "../repositories/days";
import {
  countedBillTotals,
  moneyReceived,
  roomNightTotals,
  type DayFilter,
} from "../repositories/money";
import { readReport, VIEW_DASHBOARD } from "./shared";

/**
 * The dashboard (EPIC-07/D6): the day's money, and the floor, the stations,
 * the inn and the lounge now, read in one snapshot (D1). Money is the
 * dashboard's day's (D4, D5, D9); the inn and the lounge use their own
 * "today" (EPIC-06/D3, EPIC-05/D11) and are `null` while their module is
 * off for the actor, though their rows still count in revenue.
 */

type Money = DashboardView["money"];
type Stations = DashboardView["stations"];

const MINUTE = 60_000;

/** Money received with no payment: every method of `RECEIVED_METHODS`, at 0 (D9). */
const noneReceived = (): MoneyReceived => ({
  methods: RECEIVED_METHODS.map((method) => ({ method, amount: 0, tips: 0, count: 0 })),
  overpayments: { amount: 0, tips: 0, count: 0 },
  chargedToRooms: { amount: 0, count: 0 },
});

/**
 * `GET /reports/dashboard` (`reporting.dashboard.view`). Before any business
 * day exists, `day` is `null` and the money is 0; the counts are still now.
 */
export async function getDashboard(ctx: Ctx): Promise<Result<DashboardView, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_DASHBOARD);
  const now = ctx.clock.now();
  const innOn = ctx.actor.flags.has(MODULES.inn.flag);
  const loungeOn = ctx.actor.flags.has(MODULES.lounge.flag);

  return readReport(ctx, async (tx) => {
    // One statement after another: the snapshot's transaction runs one at a time.
    const settings = await reportSettings(tx);
    const day = await dashboardDay(tx);
    const money = day ? await dayMoney(tx, day) : noMoney();
    const floor = await floorCounts(tx);
    const stations = stationsOf(
      await stationCounts(tx, new Date(now.getTime() - settings.lateTicketMinutes * MINUTE)),
    );
    const inn = innOn ? await innCounts(tx, now) : null;
    const lounge = loungeOn ? await loungeCounts(tx, now, settings.timezone) : null;

    const { approvals, reviews, ...floorNow } = floor;
    return ok({
      day: day && {
        id: day.id,
        number: day.number,
        businessDate: day.businessDate,
        status: day.status,
        openedAt: day.openedAt.toISOString(),
        closedAt: day.closedAt?.toISOString() ?? null,
      },
      money,
      floor: floorNow,
      stations,
      inn,
      lounge,
      needsYou: { approvals, reviews },
      asOf: now.toISOString(),
    });
  });
}

// ── Money (D4, D5, D9) ────────────────────────────────────────────────────

/**
 * The day's money: food and drink split into bar and kitchen, room nights
 * on its `businessDate`, tips, received by method, and expected cash, which
 * for a closed day is the stored figure and for an open one the float plus
 * the day's cash payments and their tips, on bills and folios, overpayments
 * left out, as the close computes it (EPIC-04/D7).
 */
async function dayMoney(tx: Tx, day: ReportDay): Promise<Money> {
  const filter: DayFilter = { dayIds: [day.id] };
  const counted = await countedBillTotals(tx, filter);
  const split = stationSplit(await stationLines(tx, filter));
  const nights = await roomNightTotals(tx, { from: day.businessDate, to: day.businessDate });
  const received = await moneyReceived(tx, filter);
  const cash = received.methods.find((row) => row.method === "cash");
  const expectedCash =
    day.status === "closed" && day.expectedCash !== null
      ? day.expectedCash
      : day.openingFloat + (cash ? cash.amount + cash.tips : 0);
  return {
    revenue: counted.amount + nights.amount,
    foodAndDrink: counted.amount,
    bar: split.bar,
    kitchen: split.kitchen,
    rooms: nights.amount,
    tips: counted.tips,
    expectedCash,
    received,
  };
}

/** Before any day exists, every figure is 0 (D6). */
function noMoney(): Money {
  return {
    revenue: 0,
    foodAndDrink: 0,
    bar: 0,
    kitchen: 0,
    rooms: 0,
    tips: 0,
    expectedCash: 0,
    received: noneReceived(),
  };
}

/**
 * Shares each bill's counted amount among its lines with `allocate` (D5),
 * the reference itself: one day's lines are few, so it runs here rather
 * than in SQL. Bar plus kitchen is the bills' counted amount exactly.
 */
export function stationSplit(lines: readonly StationLine[]): { bar: number; kitchen: number } {
  const bills = new Map<string, { amount: number; lines: StationLine[] }>();
  for (const line of lines) {
    const bill = bills.get(line.billId) ?? { amount: line.billAmount, lines: [] };
    bill.lines.push(line);
    bills.set(line.billId, bill);
  }
  const totals = { bar: 0, kitchen: 0 };
  for (const bill of bills.values()) {
    const shares = allocate(
      bill.amount,
      bill.lines.map((line) => ({ id: line.lineId, net: line.net })),
    );
    shares.forEach((share, index) => {
      totals[bill.lines[index]!.station] += share.amount;
    });
  }
  return totals;
}

// ── The stations (D6) ─────────────────────────────────────────────────────

function stationsOf(rows: Awaited<ReturnType<typeof stationCounts>>): Stations {
  const of = (station: "bar" | "kitchen") => {
    const row = rows.find((candidate) => candidate.station === station);
    return { waiting: row?.waiting ?? 0, late: row?.late ?? 0, ready: row?.ready ?? 0 };
  };
  return { bar: of("bar"), kitchen: of("kitchen") };
}

// ── The inn (EPIC-06/D3, D21) ─────────────────────────────────────────────

/**
 * Live rooms with a `checked_in` booking, of live rooms, out of order apart;
 * arrivals and departures for the inn's `today` at `now`, as the room
 * board's chips count them, and the overdue among the departures.
 */
async function innCounts(tx: Tx, now: Date): Promise<NonNullable<DashboardView["inn"]>> {
  const times = await innTimes(tx);
  const day = innDayAt(now, times.timezone, times.checkOutTime);
  const rooms = await liveRooms(tx);
  const bookings = await boardBookings(tx, dbDate(day.today));

  const occupied = new Set<string>();
  let arrivals = 0;
  let departures = 0;
  let overdue = 0;
  for (const booking of bookings) {
    const stay = {
      status: booking.status,
      checkInDate: dateOf(booking.checkInDate),
      checkOutDate: dateOf(booking.checkOutDate),
    };
    if (booking.status === "checked_in" && booking.roomId && booking.liveRoom) {
      occupied.add(booking.roomId);
    }
    if (isArriving(stay, day)) arrivals += 1;
    if (isDueOut(stay, day)) departures += 1;
    if (isOverdue(stay, day)) overdue += 1;
  }
  return {
    roomsOccupied: occupied.size,
    roomsTotal: rooms.total,
    outOfOrder: rooms.outOfOrder,
    arrivals,
    departures,
    overdue,
  };
}

// ── The lounge (EPIC-05/D11) ──────────────────────────────────────────────

/** The lounge's Today list by its own rule: booked (of which late), seated and completed. */
async function loungeCounts(
  tx: Tx,
  now: Date,
  timezone: string,
): Promise<NonNullable<DashboardView["lounge"]>> {
  const day = loungeDayAt(now, timezone);
  const today = (await todayCandidates(tx, day, now)).filter(
    (row) => listViewOf(row, day, now) === "today",
  );
  const booked = today.filter((row) => row.status === "booked");
  return {
    booked: booked.length,
    late: booked.filter((row) => isLate(row, now)).length,
    seated: today.filter((row) => row.status === "seated").length,
    completed: today.filter((row) => row.status === "completed").length,
  };
}
