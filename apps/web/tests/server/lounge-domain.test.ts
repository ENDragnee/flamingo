import {
  canMarkNoShow,
  canSeat,
  capacityWarning,
  isChangeable,
  isEnded,
  isLate,
  isLive,
  localTimeOf,
  nextStatus,
  overlaps,
  reservationWindow,
  seatableTables,
  startsTooLongAgo,
  toReservationView,
  windowMinutes,
  type CandidateTable,
  type ReservationRecord,
} from "@waldo/core/lounge";
import type { ReservationStatus } from "@waldo/contracts";
import { describe, expect, it } from "vitest";

/** The lounge module's pure rules (FEATURE-0501 task 1.5; EPIC-05/D1, D2). */

const ADDIS = "Africa/Addis_Ababa";
const at = (local: string) => new Date(`${local}:00+03:00`);
const booked = (startsAt: string, endsAt: string, status: ReservationStatus = "booked") => ({
  startsAt: at(startsAt),
  endsAt: at(endsAt),
  status,
});

describe("reservationWindow", () => {
  it("turns a 21:00 booking for 3 hours into an end at 00:00 local time the next day", () => {
    const window = reservationWindow("2027-01-08", "21:00", 180, ADDIS);
    expect(window.startsAt.toISOString()).toBe("2027-01-08T18:00:00.000Z");
    expect(window.endsAt.toISOString()).toBe("2027-01-08T21:00:00.000Z");
    expect(localTimeOf(window.endsAt, ADDIS)).toBe("00:00");
    expect(windowMinutes(window)).toBe(180);
  });

  it("follows the zone's own offset, daylight saving included", () => {
    expect(reservationWindow("2027-01-08", "20:00", 120, "UTC").startsAt.toISOString()).toBe(
      "2027-01-08T20:00:00.000Z",
    );
    // Europe/London is UTC+0 in January and UTC+1 in July.
    expect(
      reservationWindow("2027-07-08", "20:00", 120, "Europe/London").startsAt.toISOString(),
    ).toBe("2027-07-08T19:00:00.000Z");
    expect(localTimeOf(new Date("2027-07-08T19:00:00Z"), "Europe/London")).toBe("20:00");
  });
});

describe("overlaps", () => {
  const window = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });

  it("does not count windows that only touch", () => {
    const early = window("2027-01-08T19:00", "2027-01-08T21:00");
    const late = window("2027-01-08T21:00", "2027-01-08T23:00");
    expect(overlaps(early, late)).toBe(false);
    expect(overlaps(late, early)).toBe(false);
  });

  it("counts windows that share any time, one inside the other included", () => {
    const evening = window("2027-01-08T21:00", "2027-01-09T00:00");
    expect(overlaps(evening, window("2027-01-08T23:00", "2027-01-09T01:00"))).toBe(true);
    expect(overlaps(evening, window("2027-01-08T22:00", "2027-01-08T22:30"))).toBe(true);
    expect(overlaps(evening, evening)).toBe(true);
  });
});

describe("capacityWarning and startsTooLongAgo", () => {
  it("warns only when the party is larger than the table", () => {
    expect(capacityWarning(6, 4)).toEqual({ partySize: 6, seats: 4 });
    expect(capacityWarning(4, 4)).toBeNull();
    expect(capacityWarning(2, 4)).toBeNull();
  });

  it("refuses a start more than 30 minutes ago", () => {
    const now = at("2027-01-08T20:00");
    expect(startsTooLongAgo(at("2027-01-08T19:29"), now)).toBe(true);
    expect(startsTooLongAgo(at("2027-01-08T19:30"), now)).toBe(false);
    expect(startsTooLongAgo(at("2027-01-08T21:00"), now)).toBe(false);
  });
});

describe("canSeat, canMarkNoShow and isLate", () => {
  const saba = booked("2027-01-08T21:00", "2027-01-09T00:00");

  it("opens seating 2 hours before the start and closes it at the end", () => {
    expect(canSeat(saba, at("2027-01-08T17:00"))).toBe(false);
    expect(canSeat(saba, at("2027-01-08T18:59"))).toBe(false);
    expect(canSeat(saba, at("2027-01-08T19:00"))).toBe(true);
    expect(canSeat(saba, at("2027-01-08T23:59"))).toBe(true);
    expect(canSeat(saba, at("2027-01-09T00:00"))).toBe(false);
    expect(canSeat({ ...saba, status: "cancelled" }, at("2027-01-08T21:00"))).toBe(false);
  });

  it("allows a no-show only once the start has passed", () => {
    expect(canMarkNoShow(saba, at("2027-01-08T20:45"))).toBe(false);
    expect(canMarkNoShow(saba, at("2027-01-08T21:00"))).toBe(false);
    expect(canMarkNoShow(saba, at("2027-01-08T21:30"))).toBe(true);
    expect(canMarkNoShow({ ...saba, status: "seated" }, at("2027-01-08T21:30"))).toBe(false);
  });

  it("is late more than 30 minutes past the start, while still booked", () => {
    expect(isLate(saba, at("2027-01-08T21:30"))).toBe(false);
    expect(isLate(saba, at("2027-01-08T21:31"))).toBe(true);
    expect(isLate({ ...saba, status: "seated" }, at("2027-01-08T22:00"))).toBe(false);
  });
});

describe("seatableTables", () => {
  const LOUNGE = "lounge";
  const TERRACE = "terrace";
  const table = (
    id: string,
    sectionId: string,
    options: Partial<Pick<CandidateTable, "hasOpenBill" | "reservations" | "seats">> = {},
  ): CandidateTable => ({
    id,
    sectionId,
    seats: 4,
    hasOpenBill: false,
    reservations: [],
    ...options,
  });
  const window = { startsAt: at("2027-01-08T21:00"), endsAt: at("2027-01-08T23:00") };
  const now = at("2027-01-08T20:30");

  it("offers a table booking its own table, then its section's, then the rest, free ones only", () => {
    const tables = [
      table("T1", TERRACE),
      table("L1", LOUNGE, { hasOpenBill: true }),
      table("L2", LOUNGE),
      table("V1", LOUNGE),
      table("L3", LOUNGE, {
        reservations: [{ id: "other", status: "booked", ...window }],
      }),
    ];
    const reservation = {
      id: "r",
      sectionId: null,
      tableId: "V1",
      tableSectionId: LOUNGE,
      ...window,
    };
    expect(seatableTables(reservation, tables, now).map(({ id }) => id)).toEqual([
      "V1",
      "L2",
      "T1",
    ]);
  });

  it("offers a section booking only its section's free tables", () => {
    const tables = [table("T1", TERRACE), table("L1", LOUNGE), table("L2", LOUNGE)];
    const reservation = {
      id: "r",
      sectionId: LOUNGE,
      tableId: null,
      tableSectionId: null,
      ...window,
    };
    expect(seatableTables(reservation, tables, now).map(({ id }) => id)).toEqual(["L1", "L2"]);
  });

  it("ignores ended reservations and the reservation itself, and holds the table from now when early", () => {
    const reservation = {
      id: "r",
      sectionId: LOUNGE,
      tableId: null,
      tableSectionId: null,
      ...window,
    };
    const before = { startsAt: at("2027-01-08T19:00"), endsAt: at("2027-01-08T21:00") };
    const tables = [
      table("L1", LOUNGE, { reservations: [{ id: "x", status: "cancelled", ...window }] }),
      table("L2", LOUNGE, { reservations: [{ id: "r", status: "booked", ...window }] }),
      // Booked until 21:00: seating at 20:30 would meet it.
      table("L3", LOUNGE, { reservations: [{ id: "y", status: "booked", ...before }] }),
    ];
    expect(seatableTables(reservation, tables, now).map(({ id }) => id)).toEqual(["L1", "L2"]);
    // At 21:00 the earlier booking's window has ended.
    expect(seatableTables(reservation, tables, at("2027-01-08T21:00")).map(({ id }) => id)).toEqual(
      ["L1", "L2", "L3"],
    );
  });
});

describe("the states of D2", () => {
  it("moves only a booked reservation on staff actions, and a seated one only with its bill", () => {
    expect(nextStatus("booked", "seat")).toBe("seated");
    expect(nextStatus("booked", "cancel")).toBe("cancelled");
    expect(nextStatus("booked", "no_show")).toBe("no_show");
    expect(nextStatus("booked", "complete")).toBeNull();
    expect(nextStatus("seated", "complete")).toBe("completed");
    for (const action of ["seat", "cancel", "no_show"] as const) {
      expect(nextStatus("seated", action)).toBeNull();
    }
  });

  it("keeps completed, cancelled and no-show final", () => {
    for (const status of ["completed", "cancelled", "no_show"] as const) {
      for (const action of ["seat", "complete", "cancel", "no_show"] as const) {
        expect(nextStatus(status, action)).toBeNull();
      }
      expect(isEnded(status)).toBe(true);
      expect(isLive(status)).toBe(false);
    }
  });

  it("lets only a booked reservation change, and counts booked and seated as live", () => {
    expect(isChangeable("booked")).toBe(true);
    expect(isChangeable("seated")).toBe(false);
    expect(isLive("booked") && isLive("seated")).toBe(true);
    expect(isEnded("booked") || isEnded("seated")).toBe(false);
  });
});

describe("toReservationView", () => {
  const lounge = { id: "0194f5a0-0000-7000-8000-000000000001", name: "Lounge" };
  const row: ReservationRecord = {
    id: "0194f5a0-0000-7000-8000-000000000002",
    guestName: "Saba",
    phone: "0911223344",
    partySize: 6,
    startsAt: at("2027-01-08T21:00"),
    endsAt: at("2027-01-09T00:00"),
    sectionId: null,
    tableId: "0194f5a0-0000-7000-8000-000000000003",
    status: "booked",
    overCapacityOk: false,
    note: null,
    billId: null,
    createdAt: at("2027-01-07T10:00"),
    seatedAt: null,
    endedAt: null,
    version: 0,
    createdBy: { id: "0194f5a0-0000-7000-8000-000000000004", name: "Ruth Assefa" },
    section: null,
    table: { id: "0194f5a0-0000-7000-8000-000000000003", label: "V1", seats: 6, section: lounge },
  };

  it("shows the phone only when asked, and a table booking's section through its table", () => {
    const view = toReservationView(row, { now: at("2027-01-08T21:40"), showPhone: false });
    expect(view).not.toHaveProperty("phone");
    expect(view).toMatchObject({
      place: "table",
      section: lounge,
      table: { label: "V1", seats: 6 },
      minutes: 180,
      late: true,
      startsAt: "2027-01-08T18:00:00.000Z",
    });
    expect(toReservationView(row, { now: at("2027-01-08T20:00"), showPhone: true })).toMatchObject({
      phone: "0911223344",
      late: false,
    });
  });

  it("calls a section booking a section booking, seated or not", () => {
    const section = { ...row, sectionId: lounge.id, tableId: null, table: null, section: lounge };
    expect(
      toReservationView(section, { now: at("2027-01-08T20:00"), showPhone: false }),
    ).toMatchObject({ place: "section", section: lounge, table: null });
  });
});
