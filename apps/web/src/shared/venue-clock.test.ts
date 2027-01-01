import { describe, expect, it } from "vitest";
import { venueClock } from "./venue-clock";

describe("venueClock", () => {
  it("reads the time and the date where the venue is", () => {
    const addis = venueClock("Africa/Addis_Ababa");
    expect(addis.time("2026-12-30T17:00:00.000Z")).toBe("20:00");
    expect(addis.date("2026-12-30T17:00:00.000Z")).toBe("Wed 30 Dec");
    expect(addis.day("2026-12-30T17:00:00.000Z")).toBe("2026-12-30");
    // Past midnight there, still the day before in UTC.
    expect(addis.time("2026-12-30T21:00:00.000Z")).toBe("00:00");
    expect(addis.date("2026-12-30T21:00:00.000Z")).toBe("Thu 31 Dec");
    expect(addis.day("2026-12-30T21:00:00.000Z")).toBe("2026-12-31");
  });
});
