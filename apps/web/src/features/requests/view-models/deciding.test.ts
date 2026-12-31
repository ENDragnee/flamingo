import { ApiError, type BookingListEntry, type Reservation } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { venueClock } from "@/shared/venue-clock";
import { decided, MAY_ALL, minute, roomRequest, tableRequest } from "../testing/requests-api";
import {
  bookingOption,
  decisionRefusalOf,
  declineReasons,
  doneText,
  linkedRequestId,
  linkRefusalText,
  overText,
  phoneToFind,
  readReason,
  reservationOptions,
  stepsFor,
} from "./deciding";

const clock = venueClock("Africa/Addis_Ababa");
const conflict = (reason: string, details: object = {}) =>
  new ApiError(409, "conflict", "The API's words", { reason, ...details });

describe("what may be done", () => {
  const room = roomRequest("Abebe");
  const table = tableRequest("Saba");

  it("offers a table request no reservation form, which does not exist yet", () => {
    expect(stepsFor(room, MAY_ALL)).toEqual(["book", "link", "decline"]);
    expect(stepsFor(table, MAY_ALL)).toEqual(["link", "decline"]);
  });

  it("offers nothing on a decided one", () => {
    expect(stepsFor({ ...room, ...decided("declined") }, MAY_ALL)).toEqual([]);
  });

  it("leaves out what the person may not do, or what is switched off", () => {
    const innOff = { ...MAY_ALL, book: false, linkBooking: false };
    expect(stepsFor(room, innOff)).toEqual(["decline"]);
    expect(stepsFor(table, innOff)).toEqual(["link", "decline"]);
    expect(stepsFor(table, { ...MAY_ALL, linkReservation: false })).toEqual(["decline"]);
    // The room board is a permission of its own, and only the form needs it.
    expect(stepsFor(room, { ...MAY_ALL, book: false })).toEqual(["link", "decline"]);
  });
});

describe("what became of it", () => {
  const booking = { id: "b", status: "booked" as const, label: "Abebe Kebede, 12–14 Jan" };

  it("names the booking of a confirmed one", () => {
    expect(doneText({ ...roomRequest("Abebe"), ...decided("confirmed"), booking })).toBe(
      "Abebe's request is confirmed: Abebe Kebede, 12–14 Jan.",
    );
    expect(doneText({ ...roomRequest("Abebe"), ...decided("declined") })).toBe(
      "Abebe's request is declined.",
    );
  });

  it("says who was first, and tells a person's own decision apart", () => {
    const one = { ...roomRequest("Abebe"), ...decided("confirmed", minute(60)), booking };
    expect(overText(roomRequest("Abebe"), "desk-2", clock)).toBeNull();
    expect(overText(one, "desk-2", clock)).toBe(
      "This request was decided meanwhile. Confirmed by Hana Girma, Sun 10 Jan 13:00. It became the booking Abebe Kebede, 12–14 Jan. Nothing you entered here was saved.",
    );
    expect(overText(one, "desk-1", clock)).toMatch(/^You have decided this request already\./);
    expect(overText(one, "desk-1", clock)).not.toContain("Nothing you entered");
  });
});

describe("refusals", () => {
  it("says why a booking or reservation can't be linked", () => {
    expect(linkRefusalText(conflict("not_live"), "lounge", undefined)).toBe(
      "That reservation has ended, so it can't be linked. Choose another one.",
    );
    const unknown = new ApiError(422, "validation", "No such booking", {
      fields: [{ field: "bookingId", messages: ["No such booking"] }],
    });
    expect(linkRefusalText(unknown, "room", undefined)).toBe(
      "That booking no longer exists. Choose another one.",
    );
  });

  it("names the other request of one that is linked already", () => {
    const taken = conflict("already_linked", { requestId: "request-2" });
    expect(linkedRequestId(taken)).toBe("request-2");
    expect(linkedRequestId(conflict("not_live"))).toBeNull();
    expect(linkRefusalText(taken, "room", undefined)).toBe(
      "That booking is already linked to another request. Choose another one.",
    );
    expect(linkRefusalText(taken, "room", roomRequest("Liya Haile"))).toBe(
      "That booking is already linked to another request: Liya Haile, Tue 12 Jan to Thu 14 Jan, 2 nights. Choose another one.",
    );
  });

  it("keeps the inn's own words, and explains a permission that is gone", () => {
    expect(decisionRefusalOf(conflict("no_room_free")).message).toBe("The API's words");
    expect(decisionRefusalOf(new ApiError(403, "forbidden", "Forbidden")).message).toMatch(
      /^You can't do this now/,
    );
  });
});

describe("what to link", () => {
  it("looks for an Ethiopian phone in the form that finds both ways of writing it", () => {
    expect(phoneToFind("+251911234567")).toBe("0911234567");
    expect(phoneToFind("+447700900123")).toBe("+447700900123");
  });

  it("marks a booking with the same phone, however it was typed", () => {
    const entry = {
      id: "b",
      guestName: "Abebe",
      phone: "0911234567",
      guests: 2,
      room: null,
      roomType: { id: "t", name: "Deluxe Double" },
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      status: "checked_in",
    } as BookingListEntry;
    expect(bookingOption(entry, roomRequest("Abebe"))).toEqual({
      id: "b",
      guestName: "Abebe",
      phone: "0911234567",
      when: "Tue 12 Jan to Thu 14 Jan",
      what: "Any Deluxe Double, 2 guests",
      marks: ["Same phone", "In house"],
    });
  });

  it("offers live reservations, the same phone first and then the day asked for", () => {
    const one = (id: string, over: Partial<Reservation>) =>
      ({
        id,
        guestName: id,
        partySize: 6,
        startsAt: "2027-01-11T17:00:00.000Z",
        section: { id: "s", name: "Terrace" },
        table: null,
        status: "booked",
        ...over,
      }) as Reservation;
    const options = reservationOptions(
      [
        one("another day", {}),
        one("ended", { status: "cancelled" }),
        one("same day", { startsAt: "2027-01-20T18:00:00.000Z" }),
        one("same phone", { phone: "0911 234 567", status: "seated" }),
      ],
      tableRequest("Saba"),
      clock,
    );
    expect(options.map(({ id }) => id)).toEqual(["same phone", "same day", "another day"]);
    expect(options[0]!.marks).toEqual(["Same phone", "Seated"]);
    expect(options[1]).toMatchObject({
      phone: null,
      when: "Wed 20 Jan, 21:00",
      what: "Any table in Terrace, 6 guests",
      marks: [],
    });
  });
});

describe("the reason for declining", () => {
  it("is one of the usual ones for this kind of request, or another", () => {
    const labels = (kind: "room" | "lounge") => declineReasons(kind).map(({ label }) => label);
    expect(labels("room")).toEqual([
      "No room free on those dates",
      "We could not reach the guest",
      "The date has passed",
      "Other",
    ]);
    expect(labels("lounge")[0]).toBe("The lounge is full at that time");
  });

  it("must be given, in at most 200 characters", () => {
    expect(readReason("not_reached", "")).toEqual({ reason: "We could not reach the guest" });
    expect(readReason("other", "  No Suite free ")).toEqual({ reason: "No Suite free" });
    for (const nothing of [readReason(null, ""), readReason("other", "  ")]) {
      expect(nothing).toEqual({ problem: "Enter a reason for declining" });
    }
    expect(readReason("other", "x".repeat(200)).problem).toBeUndefined();
    expect(readReason("other", "x".repeat(201))).toEqual({
      problem: "Keep the reason under 200 characters",
    });
  });
});
