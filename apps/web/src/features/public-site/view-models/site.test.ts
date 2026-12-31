import { describe, expect, it } from "vitest";
import {
  bookingAction,
  bookingLinks,
  guestsUpTo,
  hasContact,
  hoursLines,
  rateFrom,
  telHref,
} from "./site";

const ROOM = { href: "/request/room", label: "Book a room" };
const TABLE = { href: "/request/lounge", label: "Book a table" };
const PHONE = "+251 900 000 000";

describe("bookingLinks", () => {
  it("offers both while everything is on", () => {
    expect(bookingLinks({ requests: true, inn: true, lounge: true })).toEqual([ROOM, TABLE]);
  });

  it("leaves out the room with the inn off, and the table with the lounge off", () => {
    expect(bookingLinks({ requests: true, inn: false, lounge: true })).toEqual([TABLE]);
    expect(bookingLinks({ requests: true, inn: true, lounge: false })).toEqual([ROOM]);
  });

  it("offers neither with requests off", () => {
    expect(bookingLinks({ requests: false, inn: true, lounge: true })).toEqual([]);
  });
});

describe("telHref", () => {
  it("dials the digits of what was typed", () => {
    expect(telHref(PHONE)).toBe("tel:+251900000000");
    expect(telHref(" 011-555 (01) 23")).toBe("tel:0115550123");
  });

  it("is nothing without digits", () => {
    expect(telHref("ask inside")).toBeNull();
  });
});

describe("bookingAction", () => {
  it("leads to both links, or straight to the only one", () => {
    expect(bookingAction([ROOM, TABLE], PHONE)).toEqual({
      href: "#book",
      label: "Book a room or table",
    });
    expect(bookingAction([TABLE], PHONE)).toEqual(TABLE);
  });

  it("is Call us with no request open, and only when a phone is set", () => {
    expect(bookingAction([], PHONE)).toEqual({ href: "tel:+251900000000", label: "Call us" });
    expect(bookingAction([], null)).toBeNull();
  });
});

describe("rateFrom", () => {
  it("says a whole rate without cents", () => {
    expect(rateFrom(240_000)).toBe("from 2,400 ETB a night");
    expect(rateFrom(240_050)).toBe("from 2,400.50 ETB a night");
  });
});

it("says how many guests a room takes", () => {
  expect(guestsUpTo(1)).toBe("For 1 guest");
  expect(guestsUpTo(4)).toBe("Up to 4 guests");
});

it("has contact details once one fact besides the headline is set", () => {
  const none = { headline: "Flamingo", address: null, hours: null, phone: null, mapUrl: null };
  expect(hasContact(none)).toBe(false);
  expect(hasContact({ ...none, hours: "10:00–01:00" })).toBe(true);
});

it("puts each part of the hours on its own line", () => {
  expect(hoursLines("Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00")).toEqual([
    "Bar and lounge 10:00–01:00",
    "Kitchen 07:00–22:00",
  ]);
  expect(hoursLines("Every day, 10:00–01:00")).toEqual(["Every day, 10:00–01:00"]);
});
