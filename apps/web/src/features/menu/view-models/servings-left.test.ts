import type { OrderableItem } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { leftByServe, leftText, noneLeft } from "./servings-left";

const whisky: OrderableItem = {
  id: "whisky",
  name: "Whisky",
  description: null,
  station: "bar",
  tags: [],
  soldOut: false,
  serves: [
    { id: "single", name: "Single", price: 25_000 },
    { id: "double", name: "Double", price: 48_000 },
  ],
};
const left = (serves: Record<string, number>, tracking = true) =>
  leftByServe({
    tracking,
    serves: Object.entries(serves).map(([serveId, count]) => ({ serveId, left: count })),
  });

describe("servings left", () => {
  it("knows nothing while the venue does not track its stock", () => {
    expect(left({ single: 0 }, false).size).toBe(0);
    expect(left({ single: 0 }).get("single")).toBe(0);
  });

  it("has none left of an item only when no serve can be made", () => {
    expect(noneLeft(whisky, left({ single: 0, double: 0 }))).toBe(true);
    expect(noneLeft(whisky, left({ single: 1, double: 0 }))).toBe(false);
    // The single is not tracked.
    expect(noneLeft(whisky, left({ double: 0 }))).toBe(false);
    expect(noneLeft(whisky, left({}))).toBe(false);
  });

  it("says how many, and nothing for a serve that is not tracked", () => {
    expect(leftText(5)).toBe("5 left");
    expect(leftText(1200)).toBe("1,200 left");
    expect(leftText(0)).toBe("None left");
    expect(leftText(undefined)).toBeNull();
  });
});
