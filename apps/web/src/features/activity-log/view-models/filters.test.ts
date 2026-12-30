import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { emptyDates, fileNameOf, logRefusalOf, NO_FILTERS, queryOf } from "./filters";

describe("queryOf", () => {
  it("sends nothing until staff choose, and then both dates", () => {
    expect(queryOf(NO_FILTERS)).toEqual({});
    expect(
      queryOf({
        dates: { from: "2026-12-29", to: "2026-12-30" },
        actorId: "a",
        group: "money",
        outcome: "denied",
      }),
    ).toEqual({
      from: "2026-12-29",
      to: "2026-12-30",
      actorId: "a",
      group: "money",
      outcome: "denied",
    });
  });
});

describe("emptyDates", () => {
  it("names each date left empty", () => {
    expect(emptyDates(null)).toEqual({});
    expect(emptyDates({ from: "", to: "2026-12-30" })).toEqual({ from: "Choose a date" });
  });
});

describe("logRefusalOf", () => {
  const refused = (field: string, text: string) =>
    new ApiError(422, "validation", "Some fields are not valid", {
      fields: [{ field, messages: [text] }],
    });

  it("puts the API's words at the filter they are about", () => {
    const text = "Choose at most 366 days";
    expect(logRefusalOf(refused("to", text), "Else")).toEqual({
      message: text,
      fields: { to: text },
    });
  });

  it("only says what is about no filter", () => {
    const text = "This link to a page is no longer valid";
    expect(logRefusalOf(refused("cursor", text), "Else")).toEqual({ message: text, fields: {} });
  });

  it("says the API's words for a slow query, and its own for a broken one", () => {
    const slow = "This report took too long. Choose a shorter range.";
    expect(logRefusalOf(new ApiError(503, "unavailable", slow), "Else").message).toBe(slow);
    expect(logRefusalOf(new ApiError(500, "internal", "Oops"), "Else").message).toBe("Else");
    expect(logRefusalOf(new ApiError(0, "unknown", "x"), "Else").message).toMatch(/server/);
  });
});

describe("fileNameOf", () => {
  it("reads the server's name", () => {
    expect(fileNameOf('attachment; filename="a-1.csv"')).toBe("a-1.csv");
    expect(fileNameOf(null)).toBe("flamingo-audit.csv");
  });
});
