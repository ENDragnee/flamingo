import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { venueClock } from "@/shared/venue-clock";
import { atTable, booking } from "../testing/reservations-api";
import { closingName, endedText, endingRefusalOf, leftRefusalStands, readClosing } from "./closing";

const conflict = (message: string, reason?: string) =>
  new ApiError(409, "conflict", message, reason && { reason });

describe("readClosing", () => {
  it("is nothing until one is chosen", () => {
    expect(readClosing(null, "Called us")).toBeNull();
  });

  it("keeps a cancellation's note, trimmed, and leaves an empty one out", () => {
    expect(readClosing("cancelled", " Called us ")).toEqual({
      kind: "cancelled",
      body: { note: "Called us" },
    });
    expect(readClosing("cancelled", "  ")).toEqual({ kind: "cancelled", body: {} });
  });

  it("sends no note with a no-show, which keeps none", () => {
    expect(readClosing("no_show", "Called us")).toEqual({ kind: "no_show" });
  });
});

describe("closingName", () => {
  const clock = venueClock("Africa/Addis_Ababa");

  it("names the guest, the table or else the section, and when", () => {
    expect(closingName(booking("Saba", atTable("V1")), clock)).toBe(
      "Saba, V1, Wed 30 Dec at 20:00",
    );
    expect(closingName(booking("Rahel"), clock)).toBe("Rahel, Lounge, Wed 30 Dec at 20:00");
  });
});

describe("endedText", () => {
  it("says what became of the reservation", () => {
    expect(endedText("Saba", { kind: "cancelled", body: {} })).toBe("Saba: cancelled.");
    expect(endedText("Saba", { kind: "no_show" })).toBe("Saba: marked a no-show.");
    expect(endedText("Saba", { kind: "left" })).toBe(
      "Saba: left without ordering. The table is free.",
    );
  });
});

describe("a refusal", () => {
  it("is said in the API's words", () => {
    expect(endingRefusalOf(conflict("Too early", "not_started")).message).toBe("Too early");
  });

  it("of 'Left without ordering' stands while the party is seated", () => {
    expect(leftRefusalStands("seated", conflict("Has an order", "bill_has_rounds"))).toBe(true);
    expect(leftRefusalStands("completed", conflict("Has an order", "bill_has_rounds"))).toBe(false);
  });

  it("stands after that only when the party was not seated", () => {
    expect(leftRefusalStands("completed", conflict("Not seated"))).toBe(true);
    expect(leftRefusalStands("completed", null)).toBe(false);
  });
});
