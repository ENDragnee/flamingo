import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { venueClock } from "@/shared/venue-clock";
import { stockOf } from "../testing/stock-api";
import { factsOf, itemRefusalOf, mayTryAgain, placeText } from "./history";

const clock = venueClock("Africa/Addis_Ababa");

describe("factsOf", () => {
  it("leaves out what an item does not have, and dates a day that is closed", () => {
    const eggs = stockOf("Eggs", {
      unit: "piece",
      packSize: null,
      packLabel: null,
      lowAt: 1,
      usedToday: 12,
      countedAt: null,
      recipeCount: 1,
    });
    expect(factsOf(eggs, { businessDate: "2026-12-30", open: false }, clock)).toEqual([
      { label: "Low at", value: "1 piece" },
      { label: "Used on Wed 30 Dec", value: "12 pieces" },
      { label: "Waste on Wed 30 Dec", value: "0 pieces" },
      { label: "Last counted", value: "Never" },
      { label: "In recipes", value: "1 serve" },
    ]);
    expect(factsOf(eggs, null, clock).map(({ label }) => label)).toEqual([
      "Low at",
      "Last counted",
      "In recipes",
    ]);
  });
});

it("names the station alone for an item without a category", () => {
  expect(placeText({ station: "kitchen", category: null })).toBe("Kitchen");
});

describe("itemRefusalOf", () => {
  const bar = { stations: ["bar"], listRefused: false } as const;
  const both = { stations: ["bar", "kitchen"], listRefused: false } as const;
  const refused = (status: number, code: string) => new ApiError(status, code, "From the API");

  it("blames the other station only when there is one they do not see", () => {
    const error = refused(403, "forbidden");
    expect(itemRefusalOf(error, bar)).toMatch(/in the kitchen's stock/);
    expect(itemRefusalOf(error, { ...bar, listRefused: true })).toMatch(/can't see the stock/);
    expect(itemRefusalOf(error, both)).toMatch(/can't see the stock/);
    expect(mayTryAgain(error)).toBe(false);
  });

  it("takes an address that is no id as an item that does not exist", () => {
    for (const error of [refused(404, "not_found"), refused(422, "validation")]) {
      expect(itemRefusalOf(error, both)).toMatch(/no such stock item/);
    }
  });

  it("offers another try when the server failed", () => {
    expect(itemRefusalOf(refused(500, "internal"), both)).toBe(
      "Couldn't load this item. Try again.",
    );
    expect(mayTryAgain(refused(500, "internal"))).toBe(true);
  });
});
