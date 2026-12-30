import {
  configureApiClient,
  type CurrentDay,
  type RevenueReport,
  type TipsReport,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const ME = "admin-1";

const HANA = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Hana Girma",
  role: { key: "waiter", name: "Waiter" },
  deactivated: false,
};
const ABEL = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Abel Bekele",
  role: { key: "bartender", name: "Bartender" },
  deactivated: true,
};

/** 30 December's day, open. */
export const OPEN_DAY: CurrentDay = {
  id: "33333333-3333-4333-8333-333333333333",
  number: 12,
  businessDate: "2026-12-30",
  status: "open",
  openingFloat: 0,
  openedAt: "2026-12-30T06:05:00.000Z",
  openedBy: { id: HANA.id, name: "Dawit Bekele" },
};

/** Two closed days: 690 ETB of food and drink and one night of 3,500 ETB. */
export const revenueOf = (change: Partial<RevenueReport> = {}): RevenueReport => ({
  from: "2026-12-28",
  to: "2026-12-29",
  includesOpenDay: false,
  revenue: 419_000,
  foodAndDrink: { total: 69_000, bar: 24_000, kitchen: 45_000 },
  rooms: { revenue: 350_000, nights: 1, averageRate: 350_000 },
  byOwner: [
    { owner: HANA, amount: 50_000 },
    { owner: ABEL, amount: 19_000 },
  ],
  bySection: [
    { id: "s-1", name: "Lounge", removed: false, amount: 40_000 },
    { id: "s-2", name: "Terrace", removed: true, amount: 20_000 },
    { id: null, name: "Tabs", removed: false, amount: 9_000 },
  ],
  byDay: [
    { date: "2026-12-28", bar: 24_000, kitchen: 0, rooms: 0 },
    { date: "2026-12-29", bar: 0, kitchen: 45_000, rooms: 350_000 },
  ],
  previous: { from: "2026-12-26", to: "2026-12-27", revenue: 400_000 },
  bestSellers: [{ menuItemId: "m-1", name: "Tibs", units: 3, amount: 45_000 }],
  received: {
    methods: [
      { method: "cash", amount: 50_000, tips: 5_000, count: 2 },
      { method: "card", amount: 0, tips: 0, count: 0 },
      { method: "telebirr", amount: 0, tips: 0, count: 0 },
      { method: "cbe_birr", amount: 0, tips: 0, count: 0 },
      { method: "mpesa", amount: 0, tips: 0, count: 0 },
    ],
    overpayments: { amount: 1_000, tips: 0, count: 1 },
    chargedToRooms: { amount: 19_000, count: 1 },
  },
  ...change,
});

export const tipsOf = (change: Partial<TipsReport> = {}): TipsReport => ({
  from: "2026-12-28",
  to: "2026-12-29",
  includesOpenDay: false,
  total: 6_000,
  owners: [
    { owner: HANA, tips: 6_000, cashTips: 5_000, paidBills: 2 },
    { owner: ABEL, tips: 0, cashTips: 0, paidBills: 1 },
  ],
  ...change,
});

interface ReportsWorld {
  day?: CurrentDay | "refused" | "down" | null;
  revenue?: RevenueReport;
  tips?: TipsReport;
}

/** The report routes (EPIC-07/D8, D10, D14) and the day, with the queries they were asked. */
export function createReportsApi({
  day = OPEN_DAY,
  revenue = revenueOf(),
  tips = tipsOf(),
}: ReportsWorld = {}) {
  configureApiClient("http://localhost/api/v1");
  const reads: string[] = [];
  const tipReads: string[] = [];
  const exports: string[] = [];
  const file = (report: string) =>
    http.get(`*/api/v1/reports/${report}/export`, ({ request }) => {
      exports.push(`${report}${new URL(request.url).search}`);
      return new HttpResponse("\uFEFFDate,Bar\r\n2026-12-28,240.00\r\n", {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="flamingo-${report}-2026-12-28-to-2026-12-29.csv"`,
        },
      });
    });
  return {
    reads,
    tipReads,
    exports,
    handlers: [
      http.get("*/api/v1/day", () => {
        if (day === "refused") return refuse(403, "forbidden", "Not allowed");
        if (day === "down") return refuse(404, "not_found", "Not here");
        return HttpResponse.json({ data: day });
      }),
      http.get("*/api/v1/reports/revenue", ({ request }) => {
        reads.push(new URL(request.url).search);
        return HttpResponse.json({ data: revenue });
      }),
      http.get("*/api/v1/reports/tips", ({ request }) => {
        tipReads.push(new URL(request.url).search);
        return HttpResponse.json({ data: tips });
      }),
      file("revenue"),
      file("tips"),
    ],
  };
}
