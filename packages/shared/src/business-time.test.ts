import { describe, expect, it } from "vitest";
import {
  addDays,
  fixedClock,
  isTimeZone,
  localDate,
  localDateOf,
  nightsBetween,
} from "./business-time";
import { isUuid, newId } from "./ids";

describe("localDateOf", () => {
  it("answers in the given time zone, not UTC", () => {
    // 22:30 UTC on the 14th is 01:30 on the 15th in Addis Ababa (UTC+3).
    const instant = new Date("2026-12-14T22:30:00Z");
    expect(localDateOf(instant, "Africa/Addis_Ababa")).toBe("2026-12-15");
    expect(localDateOf(instant, "UTC")).toBe("2026-12-14");
    expect(localDateOf(new Date("2026-12-14T20:59:59Z"), "Africa/Addis_Ababa")).toBe("2026-12-14");
  });

  it("rejects an unknown time zone", () => {
    expect(isTimeZone("Africa/Addis_Ababa")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(() => localDateOf(new Date(), "Mars/Olympus")).toThrow(RangeError);
  });
});

describe("local dates", () => {
  it("rejects dates that do not exist", () => {
    expect(() => localDate("2026-02-30")).toThrow(RangeError);
    expect(localDate("2028-02-29")).toBe("2028-02-29");
  });

  it("counts nights across a month end", () => {
    const checkIn = localDate("2026-12-30");
    expect(addDays(checkIn, 3)).toBe("2027-01-02");
    expect(nightsBetween(checkIn, localDate("2027-01-02"))).toBe(3);
  });

  it("fixes the clock for tests", () => {
    expect(fixedClock("2026-12-15T08:00:00Z").now().toISOString()).toBe("2026-12-15T08:00:00.000Z");
  });
});

describe("newId", () => {
  it("makes time-ordered UUID v7 ids", () => {
    const a = newId();
    const b = newId();
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe("7");
    expect(a < b).toBe(true);
  });
});
