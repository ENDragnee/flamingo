import { configureApiClient, type Dashboard } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

export const ME = "admin-1";

/** An open day in Addis Ababa, 30 December, with every module on. */
export const dashboardOf = (change: Partial<Dashboard> = {}): Dashboard => ({
  day: {
    id: "day-1",
    number: 12,
    businessDate: "2026-12-30",
    status: "open",
    openedAt: "2026-12-30T06:05:00.000Z",
    closedAt: null,
  },
  money: {
    revenue: 419_000,
    foodAndDrink: 69_000,
    bar: 24_000,
    kitchen: 45_000,
    rooms: 350_000,
    tips: 5_000,
    expectedCash: 274_000,
    received: {
      methods: [
        { method: "cash", amount: 69_000, tips: 5_000, count: 2 },
        { method: "card", amount: 0, tips: 0, count: 0 },
        { method: "telebirr", amount: 0, tips: 0, count: 0 },
        { method: "cbe_birr", amount: 0, tips: 0, count: 0 },
        { method: "mpesa", amount: 0, tips: 0, count: 0 },
      ],
      overpayments: { amount: 0, tips: 0, count: 0 },
      chargedToRooms: { amount: 0, count: 0 },
    },
  },
  floor: {
    openBills: 6,
    openTabs: 2,
    tablesOccupied: 4,
    tablesTotal: 18,
    roundsAwaiting: 1,
    openCalls: 3,
  },
  stations: {
    bar: { waiting: 5, late: 2, ready: 1 },
    kitchen: { waiting: 3, late: 0, ready: 4 },
  },
  inn: {
    roomsOccupied: 7,
    roomsTotal: 12,
    outOfOrder: 1,
    arrivals: 2,
    departures: 3,
    overdue: 1,
  },
  lounge: { booked: 4, late: 1, seated: 2, completed: 5 },
  needsYou: { approvals: 0, reviews: 0 },
  asOf: "2026-12-30T17:00:00.000Z",
  ...change,
});

/** `GET /reports/dashboard`: `answer` is what it says next, or `null` when it is refused. */
export function createDashboardApi(dashboard: Dashboard) {
  configureApiClient("http://localhost/api/v1");
  const world: { answer: Dashboard | null | "down" } = { answer: dashboard };
  return {
    world,
    handlers: [
      http.get("*/api/v1/reports/dashboard", () => {
        if (world.answer === "down") return refuse(503, "unavailable", "It took too long");
        return world.answer
          ? HttpResponse.json({ data: world.answer })
          : refuse(403, "forbidden", "Reports are switched off");
      }),
    ],
  };
}
