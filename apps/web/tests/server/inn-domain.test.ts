import type { BookingStatus } from "@waldo/contracts";
import {
  addDays,
  canCheckIn,
  canMarkNoShow,
  canReverse,
  canStartOn,
  checkInRefusal,
  dueNights,
  firstFullNight,
  folioBalance,
  freeByNight,
  isArriving,
  isDueOut,
  isLateArrival,
  isNotClosed,
  isOverdue,
  isUpcoming,
  localDay,
  nextBookingStatus,
  nextRoomStatus,
  nightDescription,
  nightsOf,
  overbookedNights,
  reversalRefusal,
  stayDates,
  surnameFrom,
  surnameMatches,
  toBookingView,
  toFolioView,
  type BookingRecord,
  type FolioLineFacts,
  type FolioRecord,
} from "@waldo/core/inn";
import { describe, expect, it } from "vitest";

/** The inn module's pure rules (FEATURE-0601 task 1.5; EPIC-06/D1 to D3, D7, D12, D16 to D19). */

const ADDIS = "Africa/Addis_Ababa";
const at = (local: string) => new Date(`${local}:00+03:00`);
const dayAt = (local: string, checkOutTime = "11:00") => localDay(at(local), ADDIS, checkOutTime);
const stay = (checkInDate: string, checkOutDate: string, status: BookingStatus = "booked") => ({
  status,
  checkInDate,
  checkOutDate,
});

describe("the inn's day (D3)", () => {
  it("makes the current night yesterday until the check-out time and today from it", () => {
    expect(dayAt("2026-12-13T09:00")).toEqual({ today: "2026-12-13", currentNight: "2026-12-12" });
    expect(dayAt("2026-12-13T10:59")).toEqual({ today: "2026-12-13", currentNight: "2026-12-12" });
    expect(dayAt("2026-12-13T11:00")).toEqual({ today: "2026-12-13", currentNight: "2026-12-13" });
    expect(dayAt("2026-12-13T23:59")).toEqual({ today: "2026-12-13", currentNight: "2026-12-13" });
    expect(dayAt("2026-12-14T00:30")).toEqual({ today: "2026-12-14", currentNight: "2026-12-13" });
  });

  it("follows the check-out time admin sets and the venue's time zone", () => {
    expect(dayAt("2026-12-13T11:30", "12:00").currentNight).toBe("2026-12-12");
    // 23:30 UTC on 12 December is 02:30 on the 13th in Addis Ababa.
    expect(localDay(new Date("2026-12-12T23:30:00Z"), ADDIS, "11:00")).toEqual({
      today: "2026-12-13",
      currentNight: "2026-12-12",
    });
  });

  it("counts 12 to 14 December as two nights, the 12th and the 13th", () => {
    expect(nightsOf("2026-12-12", "2026-12-14")).toEqual(["2026-12-12", "2026-12-13"]);
    expect(stayDates("2026-12-12", "2026-12-14").nights).toBe(2);
    expect(nightsOf("2026-12-31", "2027-01-02")).toEqual(["2026-12-31", "2027-01-01"]);
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("lets a 02:00 walk-in start on the night in progress, not before", () => {
    const day = dayAt("2026-12-13T02:00");
    expect(canStartOn("2026-12-12", day)).toBe(true);
    expect(canStartOn("2026-12-11", day)).toBe(false);
  });
});

describe("arrivals, check-in and no-show (D3, D10, D11, D21)", () => {
  it("keeps a guest booked from yesterday arriving until the stay ends", () => {
    const booking = stay("2026-12-12", "2026-12-14");
    expect(isArriving(booking, dayAt("2026-12-12T15:00"))).toBe(true);
    expect(isLateArrival(booking, dayAt("2026-12-12T15:00"))).toBe(false);
    expect(isArriving(booking, dayAt("2026-12-13T20:00"))).toBe(true);
    expect(isLateArrival(booking, dayAt("2026-12-13T20:00"))).toBe(true);
    expect(isArriving(booking, dayAt("2026-12-14T09:00"))).toBe(true);
    expect(isArriving(booking, dayAt("2026-12-14T11:00"))).toBe(false);
    expect(isNotClosed(booking, dayAt("2026-12-14T11:00"))).toBe(true);
    expect(isUpcoming(booking, dayAt("2026-12-11T20:00"))).toBe(true);
  });

  it("checks in from the arrival date until the stay is over", () => {
    const booking = stay("2026-12-12", "2026-12-14");
    expect(checkInRefusal(booking, dayAt("2026-12-11T20:00"))).toBe("not_arrived");
    expect(canCheckIn(booking, dayAt("2026-12-12T08:00"))).toBe(true);
    expect(canCheckIn(booking, dayAt("2026-12-14T10:00"))).toBe(true);
    expect(checkInRefusal(booking, dayAt("2026-12-14T11:00"))).toBe("stay_over");
    expect(checkInRefusal({ ...booking, status: "checked_in" }, dayAt("2026-12-12T15:00"))).toBe(
      "checked_in",
    );
    expect(checkInRefusal({ ...booking, status: "cancelled" }, dayAt("2026-12-12T15:00"))).toBe(
      "not_live",
    );
  });

  it("marks a no-show only once the arrival date has passed", () => {
    const booking = stay("2026-12-12", "2026-12-14");
    expect(canMarkNoShow(booking, dayAt("2026-12-12T23:00"))).toBe(false);
    expect(canMarkNoShow(booking, dayAt("2026-12-13T00:10"))).toBe(true);
    expect(canMarkNoShow({ ...booking, status: "checked_in" }, dayAt("2026-12-13T09:00"))).toBe(
      false,
    );
  });

  it("is due out on the departure date and overdue from its check-out time", () => {
    const inHouse = stay("2026-12-12", "2026-12-14", "checked_in");
    expect(isDueOut(inHouse, dayAt("2026-12-13T20:00"))).toBe(false);
    expect(isDueOut(inHouse, dayAt("2026-12-14T09:00"))).toBe(true);
    expect(isOverdue(inHouse, dayAt("2026-12-14T10:59"))).toBe(false);
    expect(isOverdue(inHouse, dayAt("2026-12-14T11:00"))).toBe(true);
  });
});

describe("the states (D2)", () => {
  it("moves a booking only along D2's arrows", () => {
    expect(nextBookingStatus("booked", "check_in")).toBe("checked_in");
    expect(nextBookingStatus("checked_in", "check_out")).toBe("checked_out");
    expect(nextBookingStatus("booked", "cancel")).toBe("cancelled");
    expect(nextBookingStatus("checked_in", "cancel")).toBeNull();
    expect(nextBookingStatus("no_show", "check_in")).toBeNull();
  });

  it("cleans a room step by step and never takes an occupied one out of order", () => {
    expect(nextRoomStatus("dirty", "start_cleaning")).toBe("cleaning");
    expect(nextRoomStatus("cleaning", "finish_cleaning")).toBe("ready");
    expect(nextRoomStatus("dirty", "finish_cleaning")).toBeNull();
    expect(nextRoomStatus("occupied", "out_of_order")).toBeNull();
    expect(nextRoomStatus("cleaning", "out_of_order")).toBe("out_of_order");
    expect(nextRoomStatus("out_of_order", "fixed")).toBe("dirty");
    expect(nextRoomStatus("ready", "check_in")).toBe("occupied");
    expect(nextRoomStatus("occupied", "move_out")).toBe("dirty");
  });
});

describe("nights (D12)", () => {
  const booking = { checkInDate: "2026-12-12", checkOutDate: "2026-12-14" };

  it("posts the first night at check-in before it has begun", () => {
    const afternoon = dayAt("2026-12-12T10:00").currentNight;
    expect(dueNights(booking, [], afternoon)).toEqual([]);
    expect(dueNights(booking, [], afternoon, { firstNight: true })).toEqual(["2026-12-12"]);
  });

  it("makes the second night due at the check-out time, once", () => {
    expect(dueNights(booking, ["2026-12-12"], dayAt("2026-12-13T10:00").currentNight)).toEqual([]);
    expect(dueNights(booking, ["2026-12-12"], dayAt("2026-12-13T11:00").currentNight)).toEqual([
      "2026-12-13",
    ]);
    expect(dueNights(booking, ["2026-12-12", "2026-12-13"], "2026-12-13")).toEqual([]);
  });

  it("never posts a night on or after the departure date", () => {
    expect(dueNights(booking, [], dayAt("2026-12-20T12:00").currentNight)).toEqual([
      "2026-12-12",
      "2026-12-13",
    ]);
  });

  it("describes a night as the folio shows it", () => {
    expect(nightDescription("2026-12-12", "Deluxe Double")).toBe("Night of 12 Dec · Deluxe Double");
  });
});

describe("availability (D7)", () => {
  const nights = ["2026-12-12", "2026-12-13", "2026-12-14"];

  it("is free when occupancy is below capacity on every night", () => {
    const occupancy = new Map([
      ["2026-12-12", 1],
      ["2026-12-13", 2],
    ]);
    expect(firstFullNight(3, occupancy, nights)).toBeNull();
    expect(freeByNight(3, occupancy, nights)).toEqual([
      { date: "2026-12-12", free: 2 },
      { date: "2026-12-13", free: 1 },
      { date: "2026-12-14", free: 3 },
    ]);
  });

  it("names the first full night, and the nights a type is overbooked", () => {
    const occupancy = new Map([
      ["2026-12-13", 3],
      ["2026-12-14", 4],
    ]);
    expect(firstFullNight(3, occupancy, nights)).toBe("2026-12-13");
    expect(overbookedNights(3, occupancy, nights)).toEqual([{ date: "2026-12-14", over: 1 }]);
    expect(firstFullNight(0, new Map(), nights)).toBe("2026-12-12");
  });
});

describe("the folio (D16, D18)", () => {
  const line = (id: string, kind: FolioLineFacts["kind"], amount: number, reversesId = null) => ({
    id,
    kind,
    amount,
    reversesId: reversesId as string | null,
  });

  it("sums nights and charges against payments", () => {
    const lines = [line("n1", "night", 350_000), line("c1", "room_charge", 50_000)];
    expect(folioBalance([...lines, line("p1", "payment", -100_000)])).toBe(300_000);
  });

  it("reverses a night or a room charge once, and never a payment", () => {
    const night = line("n1", "night", 350_000);
    const second = line("n2", "night", 350_000);
    const payment = line("p1", "payment", -100_000);
    expect(canReverse(night, [night, second, payment])).toBe(true);
    expect(reversalRefusal(payment, [night, second, payment])).toBe("not_reversible");
    const reversal = { id: "r1", kind: "reversal" as const, amount: -350_000, reversesId: "n1" };
    expect(reversalRefusal(night, [night, reversal])).toBe("already_reversed");
  });

  it("refuses a reversal that would leave the guest owed money", () => {
    const night = line("n1", "night", 350_000);
    const paid = line("p1", "payment", -350_000);
    expect(reversalRefusal(night, [night, paid])).toBe("would_owe_guest");
  });
});

describe("the guest (D8, D19, D22)", () => {
  it("matches the surname trimmed and in any case", () => {
    expect(surnameMatches("  aLi ", "Ali")).toBe(true);
    expect(surnameMatches("Alem", "Ali")).toBe(false);
    expect(surnameMatches(" ", "")).toBe(false);
    expect(surnameFrom("Yonas Tesfaye Kebede")).toBe("Kebede");
  });

  const record: BookingRecord = {
    id: "b1",
    guests: 2,
    checkInDate: new Date("2026-12-12T00:00:00Z"),
    checkOutDate: new Date("2026-12-14T00:00:00Z"),
    status: "checked_in",
    note: null,
    createdAt: new Date("2026-12-01T06:00:00Z"),
    checkedInAt: new Date("2026-12-12T11:00:00Z"),
    checkedOutAt: null,
    endedAt: null,
    version: 1,
    guest: {
      id: "g1",
      fullName: "Ahmed Ali",
      surname: "Ali",
      phone: "+251911223344",
      idDocumentType: "passport",
      idNumber: "EP1234567",
    },
    roomType: { id: "t1", name: "Deluxe Double" },
    room: { id: "r1", number: "301" },
    createdBy: { id: "u1", name: "Ruth Assefa" },
    folio: { id: "f1" },
  };

  it("shows the phone and ID only when asked for the contact", () => {
    const plain = toBookingView(record);
    expect(plain).toMatchObject({ nights: 2, checkInDate: "2026-12-12", folioId: "f1" });
    expect(JSON.stringify(plain)).not.toMatch(/phone|idNumber|EP1234567/);
    expect(toBookingView(record, { contact: true }).guest).toMatchObject({
      phone: "+251911223344",
      idDocumentType: "passport",
      idNumber: "EP1234567",
    });
  });

  it("gives the folio its balance, its reversed lines and no contact", () => {
    const folio: FolioRecord = {
      id: "f1",
      status: "open",
      openedAt: new Date("2026-12-12T11:00:00Z"),
      closedAt: null,
      booking: {
        id: "b1",
        status: "checked_in",
        checkInDate: record.checkInDate,
        checkOutDate: record.checkOutDate,
        guest: { id: "g1", fullName: "Ahmed Ali", surname: "Ali" },
        room: { id: "r1", number: "301" },
      },
      lines: [
        {
          id: "n1",
          kind: "night",
          description: "Night of 12 Dec · Deluxe Double",
          amount: 350_000,
          nightDate: new Date("2026-12-12T00:00:00Z"),
          paymentId: null,
          payment: null,
          reversesId: null,
          reason: null,
          postedAt: new Date("2026-12-12T11:00:00Z"),
          postedBy: null,
        },
        {
          id: "r1",
          kind: "reversal",
          description: "Late check-out forgiven",
          amount: -350_000,
          nightDate: null,
          paymentId: null,
          payment: null,
          reversesId: "n1",
          reason: "Late check-out forgiven",
          postedAt: new Date("2026-12-13T08:00:00Z"),
          postedBy: { id: "u1", name: "Ruth Assefa" },
        },
      ],
    };
    const view = toFolioView(folio, null);
    expect(view.balance).toBe(0);
    expect(view.lines.map(({ id, reversed }) => [id, reversed])).toEqual([
      ["n1", true],
      ["r1", false],
    ]);
    expect(view.lines[0]).toMatchObject({ nightDate: "2026-12-12", postedBy: null });
  });
});
