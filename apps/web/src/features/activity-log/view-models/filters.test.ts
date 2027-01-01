import { ApiError } from "@waldo/api-client";
import { localDate } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { historyDates, logRefusalOf, NO_FILTERS, queryOf } from "./filters";

describe("queryOf", () => {
  it("sends nothing until staff choose, and then both dates", () => {
    expect(queryOf(NO_FILTERS)).toEqual({});
    expect(
      queryOf({
        dates: { from: "2026-12-29", to: "2026-12-30" },
        actorId: "a",
        group: "money",
        outcome: "denied",
        record: { entityType: "booking", entityId: "booking-1" },
      }),
    ).toEqual({
      from: "2026-12-29",
      to: "2026-12-30",
      actorId: "a",
      group: "money",
      outcome: "denied",
      entityType: "booking",
      entityId: "booking-1",
    });
  });
});

describe("historyDates", () => {
  it("goes back as far as the API allows, 366 days with today", () => {
    expect(historyDates(localDate("2026-12-30"), localDate("2026-12-31"))).toEqual({
      from: "2025-12-31",
      to: "2026-12-31",
    });
  });

  it("starts at an entry from before that", () => {
    expect(historyDates(localDate("2024-03-01"), localDate("2026-12-31"))).toEqual({
      from: "2024-03-01",
      to: "2025-03-01",
    });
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
