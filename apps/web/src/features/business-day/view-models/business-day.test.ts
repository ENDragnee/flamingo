import { describe, expect, it } from "vitest";
import { dayName, readFloat } from "./business-day";

describe("readFloat", () => {
  it.each([
    ["2000", 200_000],
    [" 2,000.5 ", 200_050],
    ["0", 0],
  ])("reads %j as %i santim", (typed, float) => {
    expect(readFloat(typed)).toEqual({ float });
  });

  it.each(["", "  ", "-5", "2000.555", "two"])("refuses %j", (typed) => {
    expect(readFloat(typed)).toEqual({ problem: expect.any(String) });
  });
});

it("names the venue's date whatever the device's zone", () => {
  expect(dayName("2026-12-29")).toBe("Tuesday 29 December");
});
