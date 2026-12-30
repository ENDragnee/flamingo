import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { DOUBLE } from "../testing/front-desk-api";
import { bookingRefusalText, fullDateText, idText, markOf, placeText } from "./bookings";

describe("markOf", () => {
  it("names the most urgent thing about a stay", () => {
    expect(markOf({})).toBeNull();
    expect(markOf({ late: true })?.label).toBe("Late");
    expect(markOf({ notClosed: true })?.label).toBe("Not closed");
    expect(markOf({ dueOut: true })?.label).toBe("Due out");
    expect(markOf({ dueOut: true, overdue: true })?.label).toBe("Overdue");
  });
});

describe("a booking's words", () => {
  it("names the room, or the type until there is one", () => {
    expect(placeText({ room: null, roomType: DOUBLE })).toBe("Any Deluxe Double");
    expect(placeText({ room: { id: "r", number: "104" }, roomType: DOUBLE })).toBe("Room 104");
  });

  it("gives the ID only once it was taken", () => {
    expect(idText({ idDocumentType: null, idNumber: null })).toBeNull();
    expect(idText({ idDocumentType: "passport", idNumber: "EP1" })).toBe("Passport EP1");
  });

  it("gives a date with its year", () => {
    expect(fullDateText("2026-12-12")).toBe("Sat 12 Dec 2026");
  });
});

describe("bookingRefusalText", () => {
  const missing = "There is no booking at this address.";
  it.each([
    [404, "not_found", missing],
    [422, "validation", missing],
    [500, "internal", "Couldn't load the booking. Reload the page to try again."],
    [403, "forbidden", "The API's words"],
  ])("says what a %i means", (status, code, text) => {
    expect(bookingRefusalText(new ApiError(status, code as never, "The API's words"))).toBe(text);
  });
});
