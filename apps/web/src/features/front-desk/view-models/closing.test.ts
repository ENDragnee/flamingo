import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { detailsOf, refOf } from "../testing/front-desk-api";
import { closedText, closingName, closingRefusalOf, lateText, readClosing } from "./closing";

const conflict = (message: string, reason: string) =>
  new ApiError(409, "conflict", message, { reason });

describe("readClosing", () => {
  it("is nothing until one is chosen", () => {
    expect(readClosing(null, "Changed plans")).toBeNull();
  });

  it("keeps a cancellation's note, trimmed, and leaves an empty one out", () => {
    expect(readClosing("cancelled", " Changed plans ")).toEqual({
      kind: "cancelled",
      body: { note: "Changed plans" },
    });
    expect(readClosing("cancelled", "  ")).toEqual({ kind: "cancelled", body: {} });
  });

  it("sends no note with a no-show, which keeps none", () => {
    expect(readClosing("no_show", "Changed plans")).toEqual({ kind: "no_show" });
  });
});

it("names the guest, the room or type, and the dates", () => {
  expect(closingName(detailsOf())).toBe("Ahmed Ali, Any Deluxe Double, Wed 30 Dec to Fri 1 Jan");
  expect(closingName(detailsOf({ room: refOf("104") }))).toBe(
    "Ahmed Ali, Room 104, Wed 30 Dec to Fri 1 Jan",
  );
});

it("says what became of the booking", () => {
  expect(closedText(detailsOf(), { kind: "cancelled", body: {} })).toBe(
    "Ahmed Ali: cancelled. The nights are free again.",
  );
  expect(closedText(detailsOf(), { kind: "no_show" })).toBe(
    "Ahmed Ali: marked a no-show. The nights are free again.",
  );
});

describe("a refusal", () => {
  const booking = detailsOf({ checkInDate: "2026-12-31" });

  it("of a no-show that is too early names the first possible day", () => {
    const early = conflict("The guest may still arrive today", "not_started");
    expect(closingRefusalOf(early, booking).message).toBe(
      "The guest may still arrive today. It can be a no-show from Fri 1 Jan.",
    );
    expect(lateText(early)).toBeNull();
  });

  it("because someone else was first says what they did", () => {
    expect(lateText(conflict("", "checked_in"))).toMatch(/^Someone else has checked the guest in/);
    expect(lateText(conflict("", "not_live"))).toMatch(/^Someone else closed this booking first/);
  });

  it("of any other kind keeps the API's words", () => {
    const off = new ApiError(403, "forbidden", "The inn is switched off");
    expect(closingRefusalOf(off, booking).message).toBe("The inn is switched off");
    expect(lateText(off)).toBeNull();
  });
});
