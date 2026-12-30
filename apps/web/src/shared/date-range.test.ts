import { describe, expect, it } from "vitest";
import { emptyDates } from "./date-range";

describe("emptyDates", () => {
  it("names each date left empty", () => {
    expect(emptyDates(null)).toEqual({});
    expect(emptyDates({ from: "", to: "2026-12-30" })).toEqual({ from: "Choose a date" });
  });
});
