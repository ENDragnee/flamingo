import {
  configureApiClient,
  type BusinessDay,
  type CloseDay,
  type ClosedDay,
  type DayMethodTotal,
  type OpenBillBlockingClose,
  type OpenDay,
} from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse, refuseFields } from "@/shared/testing/refusals";

export const OPEN_DAY: BusinessDay = {
  id: "day-1",
  number: 12,
  businessDate: "2026-12-29",
  status: "open",
  openingFloat: 200_050,
  openedAt: "2026-12-29T06:05:00.000Z",
  openedBy: { id: "cashier-1", name: "Meron Cashier" },
};

/** The business day's routes, for component tests. `day` is the one open at the start. */
export function createDayHandlers(day: BusinessDay | null = null) {
  configureApiClient("http://localhost/api/v1");
  let current = day;
  return {
    /** Another cashier opens the day; this screen has not heard yet. */
    openElsewhere: () => {
      current = OPEN_DAY;
    },
    handlers: [
      http.get("*/api/v1/day", () => HttpResponse.json({ data: current })),
      http.post("*/api/v1/day", async ({ request }) => {
        if (current) {
          return refuse(409, "conflict", "The day is already open", { reason: "day_already_open" });
        }
        const { openingFloat } = (await request.json()) as OpenDay;
        current = { ...OPEN_DAY, openingFloat };
        return HttpResponse.json({ data: current }, { status: 201 });
      }),
    ],
  };
}

/** Tab "Yonas" (spec "Tab still open"). */
export const YONAS: OpenBillBlockingClose = {
  id: "tab-1",
  number: 31,
  kind: "tab",
  label: "Yonas",
  owner: { id: "bartender-1", name: "Sara Bartender" },
  total: 45_000,
};

const CASH: DayMethodTotal = { method: "cash", amount: 1_030_000, tips: 9_950, count: 14 };
const CARD: DayMethodTotal = { method: "card", amount: 550_000, tips: 10_000, count: 3 };

/** A day closed 150 ETB short (spec "Drawer short"). */
export const CLOSED_DAY: ClosedDay = {
  day: { ...OPEN_DAY, status: "closed" },
  closedAt: "2026-12-29T22:30:00.000Z",
  closedBy: { id: "cashier-1", name: "Meron Cashier" },
  totals: [CASH, CARD],
  expectedCash: 1_240_000,
  countedCash: 1_225_000,
  cashDifference: -15_000,
  note: "Change given twice",
};

/** The open day's close, following the API's rules, for component tests. */
export function createCloseHandlers(bills: OpenBillBlockingClose[] = []) {
  configureApiClient("http://localhost/api/v1");
  const venue = { open: true, bills, cash: CASH.amount };
  const sent: { body: CloseDay; key: string | null }[] = [];
  const expected = () => OPEN_DAY.openingFloat + venue.cash + CASH.tips;
  const notOpen = () =>
    refuse(409, "conflict", "No business day is open", { reason: "day_not_open" });
  return {
    /** What happens elsewhere; this screen has not heard yet. */
    venue,
    sent,
    handlers: [
      http.get("*/api/v1/day", () => HttpResponse.json({ data: venue.open ? OPEN_DAY : null })),
      http.get("*/api/v1/day/close", () =>
        venue.open
          ? HttpResponse.json({
              data: {
                day: OPEN_DAY,
                openBills: venue.bills,
                totals: [{ ...CASH, amount: venue.cash }, CARD],
                expectedCash: expected(),
              },
            })
          : notOpen(),
      ),
      http.post("*/api/v1/day/close", async ({ request }) => {
        const body = (await request.json()) as CloseDay;
        sent.push({ body, key: request.headers.get("idempotency-key") });
        if (!venue.open) return notOpen();
        if (venue.bills.length > 0) {
          const labels = venue.bills.map(({ label }) => label).join(", ");
          return refuse(409, "conflict", `Close every bill and tab first: ${labels}`, {
            reason: "open_bills",
            openBills: venue.bills,
          });
        }
        const cashDifference = body.countedCash - expected();
        if (cashDifference !== 0 && !body.note) {
          const state = cashDifference < 0 ? "short" : "over";
          return refuseFields(422, "validation", "Some fields are not valid", {
            note: `The drawer is ${state}: say why before closing`,
          });
        }
        venue.open = false;
        const closed: ClosedDay = {
          ...CLOSED_DAY,
          expectedCash: expected(),
          countedCash: body.countedCash,
          cashDifference,
          note: body.note ?? null,
        };
        return HttpResponse.json({ data: closed }, { status: 201 });
      }),
      http.get<{ id: string }>("*/api/v1/days/:id", ({ params }) =>
        params.id === CLOSED_DAY.day.id && !venue.open
          ? HttpResponse.json({ data: CLOSED_DAY })
          : refuse(404, "not_found", "No such closed day"),
      ),
    ],
  };
}
