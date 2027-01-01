import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { seaterOf } from "@/shared/seat-reservation";
import { atTable, booking } from "../testing/reservations-api";
import { freeTable, TOO_LATE } from "../testing/seating-api";
import { canSeat, pickText, seatingProblem, seatsText, straightTo, waiterText } from "./seating";

const WAITER = seaterOf({ opensBills: true, listsWaiters: false });
const ADMIN = seaterOf({ opensBills: true, listsWaiters: true });
const DESK = seaterOf({ opensBills: false, listsWaiters: false });
const abel = { id: "waiter-2", name: "Abel Tesfaye" };

describe("seaterOf", () => {
  it("gives a waiter the bill, asks admin, and has nobody for front desk until they can read the waiters", () => {
    expect([WAITER, ADMIN, DESK].map(({ unassigned }) => unassigned)).toEqual([
      "theirs",
      "chosen",
      "nobody",
    ]);
    expect(seaterOf({ opensBills: false, listsWaiters: true }).unassigned).toBe("chosen");
  });
});

describe("canSeat", () => {
  // 17:00 to 19:00 UTC.
  const saba = booking("Saba");
  it.each([
    ["2026-12-30T14:59:59.999Z", false],
    ["2026-12-30T15:00:00.000Z", true],
    ["2026-12-30T18:59:59.999Z", true],
    ["2026-12-30T19:00:00.000Z", false],
  ])("at %s: %s", (now, open) => {
    expect(canSeat(saba, Date.parse(now))).toBe(open);
  });

  it("is only for one that is booked", () => {
    const now = Date.parse(saba.startsAt);
    expect(canSeat({ ...saba, status: "seated" }, now)).toBe(false);
    expect(canSeat({ ...saba, status: "cancelled" }, now)).toBe(false);
  });
});

describe("straightTo", () => {
  const own = freeTable("V1", { booked: true });
  it("is the booked table when it has a waiter, whoever seats", () => {
    const served = { ...own, waiter: abel };
    for (const seater of [WAITER, ADMIN, DESK]) {
      expect(straightTo([served, freeTable("L2")], seater)).toBe(served);
    }
  });

  it("with no waiter, is only for who gets the bill", () => {
    expect(straightTo([own], WAITER)).toBe(own);
    expect(straightTo([own], ADMIN)).toBeUndefined();
    expect(straightTo([own], DESK)).toBeUndefined();
  });

  it("is never a table that was not booked", () => {
    expect(straightTo([freeTable("L2")], WAITER)).toBeUndefined();
  });
});

describe("the list of free tables", () => {
  const any = booking("Rahel");
  const atV1 = booking("Saba", atTable("V1"));
  it.each([
    [any, [freeTable("L2")], "Choose a free table in Lounge."],
    [any, [], "No table in Lounge is free now. Tables show here as they become free."],
    [atV1, [freeTable("L2")], "V1 is not free. Choose a free table."],
    [atV1, [freeTable("V1", { booked: true })], "Choose a free table."],
    [atV1, [], "V1 is not free. No other table is free now. Tables show here as they become free."],
  ])("says what to do (%#)", (one, tables, text) => {
    expect(pickText(one, tables)).toBe(text);
  });

  it("says when a table is too small, and who gets the bill", () => {
    expect(seatsText(freeTable("L2"), 4)).toBe("Seats 4");
    expect(seatsText(freeTable("L2", { overCapacity: true }), 6)).toBe("Seats 4, too small for 6");
    expect(waiterText(freeTable("L2", { waiter: abel }), DESK)).toBe("Abel Tesfaye");
    expect(waiterText(freeTable("L2"), WAITER)).toBe("No waiter, so the bill is yours");
    expect(waiterText(freeTable("L2"), DESK)).toBe("No waiter");
  });
});

describe("seatingProblem", () => {
  const conflict = (reason: string, message: string) =>
    seatingProblem(new ApiError(409, "conflict", message, { reason }), "Saba");

  it("asks about a party that is too large, in the API's words", () => {
    expect(conflict("over_capacity", "V1 seats 4. Seat 6 there anyway?")).toEqual({
      kind: "confirm",
      message: "V1 seats 4. Seat 6 there anyway?",
    });
  });

  it.each(["overlap", "table_has_bill", "day_not_open"])("leaves %s to another try", (reason) => {
    expect(conflict(reason, "Why")).toMatchObject({ kind: "retry", message: "Why" });
  });

  it("ends there when the booking can't be seated at all", () => {
    expect(conflict("not_seatable_now", TOO_LATE)).toEqual({ kind: "over", message: TOO_LATE });
    expect(conflict("not_booked", "Only a booked reservation can be seated")).toEqual({
      kind: "over",
      message:
        "Saba is already seated, or the booking was closed. The Reservations list says which.",
    });
  });

  it("says what is wrong with the table or the waiter", () => {
    const fields = (field: string, message: string) =>
      seatingProblem(
        new ApiError(422, "validation", "Some fields are not valid", {
          fields: [{ field, messages: [message] }],
        }),
        "Saba",
      );
    expect(fields("tableId", "Choose a table in Lounge").message).toBe("Choose a table in Lounge");
    expect(fields("ownerId", "Choose a waiter who is on shift").waiter).toBe(
      "Choose a waiter who is on shift",
    );
  });
});
