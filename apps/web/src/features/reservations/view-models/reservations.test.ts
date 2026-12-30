import { describe, expect, it } from "vitest";
import { ABEL, atTable, booking, ME } from "../testing/reservations-api";
import { isForWaiter, lengthText, partyText, venueClock, warningOf } from "./reservations";

describe("warningOf", () => {
  it("says a booked guest is late, and nothing of one who came or was closed", () => {
    expect(warningOf({ status: "booked", late: true }, "today")).toBe("Over 30 min late");
    expect(warningOf({ status: "booked", late: false }, "today")).toBeNull();
    expect(warningOf({ status: "seated", late: false }, "today")).toBeNull();
    expect(warningOf({ status: "no_show", late: false }, "past")).toBeNull();
  });

  it("says a past booking was never closed, rather than late", () => {
    expect(warningOf({ status: "booked", late: true }, "past")).toBe("Not closed");
  });
});

describe("isForWaiter", () => {
  const waiters = new Map([
    ["table-V1", ME.id],
    ["table-V2", ABEL.id],
    ["table-V3", null],
  ]);
  const mine = (reservation: ReturnType<typeof booking>) =>
    isForWaiter(reservation, waiters, ME.id);

  it("takes their tables, tables nobody has and bookings with no table", () => {
    expect(mine(booking("Saba", atTable("V1")))).toBe(true);
    expect(mine(booking("Saba", atTable("V3")))).toBe(true);
    expect(mine(booking("Saba"))).toBe(true);
  });

  it("leaves out another waiter's table, also for a section booking seated there", () => {
    expect(mine(booking("Saba", atTable("V2")))).toBe(false);
    expect(mine(booking("Saba", { ...atTable("V2"), place: "section", status: "seated" }))).toBe(
      false,
    );
  });

  it("keeps a table the board no longer lists", () => {
    expect(mine(booking("Saba", atTable("V9")))).toBe(true);
  });
});

describe("venueClock", () => {
  it("reads the time and the date where the venue is", () => {
    const addis = venueClock("Africa/Addis_Ababa");
    expect(addis.time("2026-12-30T17:00:00.000Z")).toBe("20:00");
    expect(addis.date("2026-12-30T17:00:00.000Z")).toBe("Wed 30 Dec");
    // Past midnight there, still the day before in UTC.
    expect(addis.time("2026-12-30T21:00:00.000Z")).toBe("00:00");
    expect(addis.date("2026-12-30T21:00:00.000Z")).toBe("Thu 31 Dec");
  });
});

describe("lengthText and partyText", () => {
  it("leave out what is zero, and count one guest", () => {
    expect([180, 90, 45].map(lengthText)).toEqual(["3 h", "1 h 30 min", "45 min"]);
    expect([1, 6].map(partyText)).toEqual(["1 guest", "6 guests"]);
  });
});
