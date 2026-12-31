import { describe, expect, it } from "vitest";
import { daysAfter, nightsListText, nightsText, stayText } from "./inn-words";

describe("stayText", () => {
  it("gives the venue's dates as they stand", () => {
    expect(stayText({ checkInDate: "2026-12-12", checkOutDate: "2026-12-14" })).toBe(
      "Sat 12 Dec to Mon 14 Dec",
    );
  });
});

describe("nights", () => {
  it("counts them", () => {
    expect([1, 3].map(nightsText)).toEqual(["1 night", "3 nights"]);
  });

  it("lists them, nights in a row as one", () => {
    const nights = ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-17"];
    expect(nightsListText(nights)).toBe("Sun 13 Dec to Tue 15 Dec, Thu 17 Dec");
    expect(nightsListText(nights, (date) => date.slice(8))).toBe("13 to 15, 17");
  });
});

it("moves a date by days, over a month's end too", () => {
  expect(daysAfter("2026-12-31", 1)).toBe("2027-01-01");
  expect(daysAfter("", 1)).toBe("");
});
