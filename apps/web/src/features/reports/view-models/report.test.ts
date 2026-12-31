import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { changeText, reportRefusalOf, seriesOf } from "./report";

const day = { date: "2026-12-30", bar: 24_000, kitchen: 45_000, rooms: 350_000 };
const figures = (business: Parameters<typeof seriesOf>[0]) =>
  seriesOf(business).map(({ label, of }) => [label, of(day)]);

describe("seriesOf", () => {
  it("gives a chip only its own business", () => {
    expect(figures("bar")).toEqual([["Bar", 24_000]]);
    expect(figures("restaurant")).toEqual([["Kitchen", 45_000]]);
    expect(figures("inn")).toEqual([["Room nights", 350_000]]);
    expect(figures("all")).toEqual([
      ["Bar", 24_000],
      ["Kitchen", 45_000],
      ["Room nights", 350_000],
      ["Revenue", 419_000],
    ]);
  });
});

describe("changeText", () => {
  const change = (revenue: number, before: number, from = "2026-12-17") =>
    changeText({ revenue, previous: { from, to: "2026-12-23", revenue: before } });

  it("compares with the period before", () => {
    expect(change(112_000, 100_000)).toBe("Up 12% on the 7 days before");
    expect(change(50_000, 100_000, "2026-12-23")).toBe("Down 50% on the day before");
    expect(change(100_001, 100_000)).toBe("Up less than 1% on the 7 days before");
    expect(change(100_000, 100_000)).toBe("The same as the 7 days before");
  });

  it("gives no percentage of nothing", () => {
    expect(change(100_000, 0)).toBe("No revenue in the 7 days before");
  });
});

describe("reportRefusalOf", () => {
  it("puts the API's words at the date, and says a time-out as sent", () => {
    const text = "Choose at most 366 days";
    const refused = new ApiError(422, "validation", "Some fields are not valid", {
      fields: [{ field: "to", messages: [text] }],
    });
    expect(reportRefusalOf(refused, "Else")).toEqual({ message: text, fields: { to: text } });
    const slow = "This report took too long. Choose a shorter range.";
    expect(reportRefusalOf(new ApiError(503, "unavailable", slow), "Else").message).toBe(slow);
    expect(reportRefusalOf(new ApiError(403, "forbidden", "x"), "Else").message).toBe(
      "You can't see the reports any more.",
    );
  });
});
