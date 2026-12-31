import { describe, expect, it } from "vitest";
import { stockOf } from "../testing/stock-api";
import {
  amountText,
  dayText,
  emptyText,
  findStock,
  lossText,
  markOf,
  packsText,
  stockFilters,
  usageText,
} from "./stock";

describe("the amounts", () => {
  it("shows packs and base units (Spirit on hand)", () => {
    const whisky = stockOf("Johnnie Walker Black", {
      onHand: 4_160,
      packs: { whole: 5, rest: 410 },
    });
    expect(packsText(whisky)).toBe("5 bottles + 410 ml");
    expect(amountText(whisky.onHand, whisky.unit)).toBe("4,160 ml");
  });

  it("counts pieces, and keeps the sign below zero", () => {
    expect(amountText(1, "piece")).toBe("1 piece");
    expect(amountText(24, "piece")).toBe("24 pieces");
    expect(amountText(-750, "ml")).toBe("-750 ml");
  });

  it.each([
    ["one pack and nothing over", { packs: { whole: 1, rest: 0 } }, "1 bottle"],
    ["less than one pack", { packs: { whole: 0, rest: 410 } }, null],
    ["below zero, or with no pack size", { packs: null }, null],
  ])("handles %s", (_case, over, text) => {
    expect(packsText(stockOf("Gin", over))).toBe(text);
  });

  it.each([
    ["box", "2 boxes"],
    ["tray", "2 trays"],
    ["glass", "2 glasses"],
    ["bottles", "2 bottles"],
    ["cake of 12", "2 cakes of 12"],
    ["bottle 750 ml", "2 bottle 750 ml"],
    ["keg (30 L)", "2 keg (30 L)"],
  ])("says two of the pack %s as %s", (packLabel, text) => {
    expect(packsText(stockOf("Any", { packLabel }))).toBe(text);
  });
});

describe("the marks", () => {
  it("marks a low item, and one below zero only as to be counted", () => {
    expect(markOf({ low: false, countNeeded: false })).toBeNull();
    expect(markOf({ low: true, countNeeded: false })?.label).toBe("Low");
    expect(markOf({ low: true, countNeeded: true })?.label).toBe("Count needed");
  });

  it("names the line loss only when there is one", () => {
    expect(lossText(0)).toBeNull();
    expect(lossText(12.5)).toBe("12.5% line loss");
  });
});

describe("used and waste", () => {
  const whisky = stockOf("Johnnie Walker Black", { usedToday: 480, wasteToday: 40 });

  it("says what today used (Bartender checks a bottle)", () => {
    const day = { businessDate: "2026-12-13", open: true };
    expect(usageText(whisky, day)).toBe("used 480 ml today · waste 40 ml");
    expect(dayText(day)).toBe("Used and waste: Sun 13 Dec, day open");
  });

  it("dates a closed day's figures", () => {
    const day = { businessDate: "2026-12-13", open: false };
    expect(usageText(whisky, day)).toBe("used 480 ml on Sun 13 Dec · waste 40 ml");
    expect(dayText(day)).toBe("Used and waste: Sun 13 Dec, day closed");
  });

  it("has no figures before the first day", () => {
    expect(usageText(whisky, null)).toBeNull();
    expect(dayText(null)).toMatch(/once a business day has been opened/);
  });
});

describe("finding an item", () => {
  const items = [
    stockOf("Tonic", { category: "Mixers", low: true }),
    stockOf("Gin", { low: true, countNeeded: true }),
    stockOf("Campari"),
    stockOf("Ice", { category: null }),
  ];
  const names = (filter: Parameters<typeof findStock>[1]["filter"], search = "") =>
    findStock(items, { filter, search }).map(({ name }) => name);

  it("offers All, Low, Count needed and the categories, with counts", () => {
    expect(stockFilters(items).map(({ label, count }) => `${label} ${count}`)).toEqual([
      "All 4",
      "Low 2",
      "Count needed 1",
      "Mixers 1",
      "Spirits 2",
    ]);
  });

  it("filters and searches in the API's order", () => {
    expect(names("all")).toEqual(["Tonic", "Gin", "Campari", "Ice"]);
    expect(names("low")).toEqual(["Tonic", "Gin"]);
    expect(names("count")).toEqual(["Gin"]);
    expect(names("category:Spirits")).toEqual(["Gin", "Campari"]);
    expect(names("category:Spirits", "  CAMP ")).toEqual(["Campari"]);
  });

  it("says why nothing is listed", () => {
    expect(emptyText(false, "low", "gin")).toMatch(/no stock items/);
    expect(emptyText(true, "low", "gin")).toMatch(/matches that search/);
    expect(emptyText(true, "low", "")).toBe("Nothing is low.");
    expect(emptyText(true, "count", " ")).toBe("Nothing needs a count.");
  });
});
