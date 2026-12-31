import { describe, expect, it } from "vitest";
import { datesOf, dayText, daysIn, presetRange, PRESETS, rangeText } from "./dates";

/** The cases of `apps/web/tests/server/reporting-domain.test.ts`, which tests the API's own rule. */
describe("presetRange", () => {
  it("counts Today from the business date, not from the clock", () => {
    // 01:00 on 14 December with 13 December's day still open.
    expect(presetRange("today", "2026-12-13")).toEqual({ from: "2026-12-13", to: "2026-12-13" });
  });

  it("starts a week on Monday and runs it to Sunday", () => {
    // 13 December 2026 is a Sunday, 14 December a Monday.
    const week = { from: "2026-12-07", to: "2026-12-13" };
    const next = { from: "2026-12-14", to: "2026-12-20" };
    expect(presetRange("this-week", "2026-12-13")).toEqual(week);
    expect(presetRange("this-week", "2026-12-14")).toEqual(next);
    expect(presetRange("last-week", "2026-12-14")).toEqual(week);
    expect(presetRange("this-week", "2026-12-16")).toEqual(next);
  });

  it.each([
    ["yesterday", "2026-12-01", "2026-11-30", "2026-11-30"],
    ["last-7-days", "2026-12-14", "2026-12-08", "2026-12-14"],
    ["this-month", "2026-12-14", "2026-12-01", "2026-12-31"],
    ["this-month", "2028-02-10", "2028-02-01", "2028-02-29"],
    ["last-month", "2026-12-14", "2026-11-01", "2026-11-30"],
    ["last-month", "2027-01-05", "2026-12-01", "2026-12-31"],
  ] as const)("%s from %s", (preset, current, from, to) => {
    expect(presetRange(preset, current)).toEqual({ from, to });
  });

  it("never asks for more than the API allows", () => {
    for (const { value } of PRESETS) {
      expect(daysIn(presetRange(value, "2026-12-14"))).toBeLessThanOrEqual(31);
    }
  });
});

describe("datesOf", () => {
  it("waits for the business date with a preset, and not with dates typed", () => {
    expect(datesOf({ preset: "today" }, null)).toBeNull();
    const dates = { from: "2026-12-01", to: "" };
    expect(datesOf({ dates }, null)).toEqual(dates);
  });
});

describe("the words for dates", () => {
  it("names a day and a range", () => {
    expect(dayText("2026-12-30")).toBe("Wed 30 Dec");
    expect(rangeText({ from: "2026-12-30", to: "2026-12-30" })).toBe("30 Dec 2026");
    expect(rangeText({ from: "2026-12-30", to: "2027-01-02" })).toBe("30 Dec 2026 to 2 Jan 2027");
    expect(daysIn({ from: "2026-01-01", to: "2027-01-01" })).toBe(366);
  });
});
