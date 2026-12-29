import { configureApiClient, type BusinessDay, type OpenDay } from "@waldo/api-client";
import { http, HttpResponse } from "msw";
import { refuse } from "@/shared/testing/refusals";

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
