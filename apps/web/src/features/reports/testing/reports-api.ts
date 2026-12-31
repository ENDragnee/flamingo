import {
  configureApiClient,
  type AuditActors,
  type CurrentDay,
  type Exception,
  type ExceptionsReport,
  type RevenueReport,
  type TipsReport,
} from "@waldo/api-client";
import { EXCEPTION_KINDS } from "@waldo/contracts";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const ME = "admin-1";

export const HANA = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Hana Girma",
  role: { key: "waiter", name: "Waiter" },
  deactivated: false,
};
export const ABEL = {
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

/** Hana's cash discount of 300 ETB on Table 4, at 20:00 on 29 December in Addis Ababa. */
export const exceptionOf = (id: string, change: Partial<Exception> = {}): Exception => ({
  id,
  kind: "discount",
  date: "2026-12-29",
  at: "2026-12-29T17:00:00.000Z",
  staff: { id: HANA.id, name: HANA.name },
  amount: 30_000,
  reason: "Group booking",
  label: "Table 4",
  billId: "b-1",
  folioId: null,
  item: null,
  approvedBy: null,
  owner: null,
  roundNumber: null,
  note: null,
  // The API sends `null` for the other kinds, which its generated type leaves out.
  method: null as unknown as Exception["method"],
  reference: null,
  reviewedBy: null,
  reviewedAt: null,
  expectedCash: null,
  countedCash: null,
  reversedKind: null,
  movedTo: null,
  ...change,
});

interface ReportsWorld {
  exceptions?: Exception[];
  actors?: AuditActors["actors"];
  pageSize?: number;
  day?: CurrentDay | "refused" | "down" | null;
  revenue?: RevenueReport;
  tips?: TipsReport;
}

/** The report routes (EPIC-07/D8, D10, D14) and the day, with the queries they were asked. */
export function createReportsApi({
  day = OPEN_DAY,
  revenue = revenueOf(),
  tips = tipsOf(),
  exceptions = [],
  actors = [HANA, ABEL].map(({ id, name, deactivated }) => ({ id, name, deactivated })),
  pageSize = 50,
}: ReportsWorld = {}) {
  configureApiClient("http://localhost/api/v1");
  const reads: string[] = [];
  const tipReads: string[] = [];
  const exceptionReads: string[] = [];
  const actorReads: string[] = [];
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
    exceptionReads,
    actorReads,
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
      file("exceptions"),
      // As the API does: the totals are of the kinds asked for, whatever the page.
      http.get("*/api/v1/reports/exceptions", ({ request }) => {
        const { search, searchParams } = new URL(request.url);
        exceptionReads.push(search);
        const [kinds, by] = [searchParams.get("kinds")?.split(","), searchParams.get("staffId")];
        const start = Number(searchParams.get("cursor") ?? 0);
        const found = exceptions.filter(
          ({ kind, staff }) => (!kinds || kinds.includes(kind)) && (!by || staff?.id === by),
        );
        const end = start + pageSize;
        const data: ExceptionsReport = {
          from: searchParams.get("from")!,
          to: searchParams.get("to")!,
          includesOpenDay: false,
          exceptions: found.slice(start, end),
          totals: EXCEPTION_KINDS.filter((kind) => !kinds || kinds.includes(kind)).map((kind) => {
            const same = found.filter((one) => one.kind === kind);
            const amount = same.reduce((sum, one) => sum + (one.amount ?? 0), 0);
            return { kind, count: same.length, amount };
          }),
          nextCursor: end < found.length ? String(end) : null,
        };
        return HttpResponse.json({ data });
      }),
      http.get("*/api/v1/audit/actors", () => {
        actorReads.push("read");
        return HttpResponse.json({ data: { actors } });
      }),
    ],
  };
}
