import { configureApiClient, type StockItem, type StockItemList } from "@waldo/api-client";
import { http, HttpResponse } from "msw";

/** A bottle at the bar, well above its low level, "stock-Campari" for Campari. */
export const stockOf = (name: string, over: Partial<StockItem> = {}): StockItem => ({
  id: `stock-${name}`,
  name,
  station: "bar",
  category: "Spirits",
  unit: "ml",
  packSize: 750,
  packLabel: "bottle",
  onHand: 1_500,
  packs: { whole: 2, rest: 0 },
  lowAt: 750,
  lossPercent: 0,
  low: false,
  countNeeded: false,
  countedAt: "2026-12-30T09:00:00.000Z",
  usedToday: 0,
  wasteToday: 0,
  recipeCount: 0,
  archivedAt: null,
  version: 0,
  ...over,
});

export const OPEN_DAY = { businessDate: "2026-12-31", open: true };

/** The stock list (EPIC-09/D14), for component tests. It answers `items` in the order given. */
export function createStockApi(items: readonly StockItem[], day: StockItemList["day"] = OPEN_DAY) {
  configureApiClient("http://localhost/api/v1");
  return [
    http.get("*/api/v1/stock/items", () =>
      HttpResponse.json({
        data: {
          day,
          neverCounted: items.filter(({ countedAt }) => countedAt === null).length,
          items,
        },
      }),
    ),
  ];
}
