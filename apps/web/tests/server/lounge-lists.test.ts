import type {
  ReservationList,
  ReservationStatus,
  ReservationView,
  UpcomingReservations,
} from "@waldo/contracts";
import { listViewOf, localDateOf, localDay, upcomingBoard } from "@waldo/core/lounge";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { signedInStaff } from "./helpers";
import { call, dataOf, errorOf } from "./service-helpers";
import { addSection, addTable, openBillOn } from "./venue-helpers";

/**
 * The Reservations list and the table board (FEATURE-0505, tasks 5.1 to
 * 5.3; lounge-reservations spec; EPIC-05/D10, D11) through the mounted
 * `/api` route, against a real database, with a fixed clock. Booking is
 * FEATURE-0502's, so the reservations are written straight to the
 * database here.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const ADDIS = "Africa/Addis_Ababa";
/** An instant on the venue's clock, "2026-12-27T20:00" in Addis Ababa (UTC+3). */
const at = (local: string) => new Date(`${local}:00+03:00`);
const fixClock = (local: string) => vi.spyOn(clock, "now").mockReturnValue(at(local));

const admin = await signedInStaff("admin", "lists-boss@example.et");
const desk = await signedInStaff("front_desk", "lists-desk@example.et");
const waiter = await signedInStaff("waiter", "lists-waiter@example.et");

/**
 * A reservation written to the database. A table booking holds `tableId`,
 * a section booking `sectionId`; a seated or completed table booking gets a
 * bill on its table and its seating fields, an ended one its `endedAt` (D15).
 */
async function book(
  place: { tableId: string } | { sectionId: string },
  from: string,
  to: string,
  {
    guestName = "Saba",
    status = "booked",
    partySize = 4,
  }: { guestName?: string; status?: ReservationStatus; partySize?: number } = {},
) {
  let seating = {};
  if ((status === "seated" || status === "completed") && "tableId" in place) {
    const { tableId } = place;
    const bill = await openBillOn(tableId, desk.id);
    if (status === "completed") {
      await db.bill.update({ where: { id: bill.id }, data: { status: "paid", closedAt: at(to) } });
    }
    seating = { tableId, billId: bill.id, seatedAt: at(from), seatedById: desk.id };
  }
  const ended = status === "completed" || status === "cancelled" || status === "no_show";
  return db.reservation.create({
    data: {
      id: newId(),
      guestName,
      phone: "+251911223344",
      partySize,
      startsAt: at(from),
      endsAt: at(to),
      ...("tableId" in place ? { tableId: place.tableId } : { sectionId: place.sectionId }),
      status,
      createdById: desk.id,
      ...seating,
      ...(ended && { endedAt: at(to) }),
    },
  });
}

const list = async (cookie: string, query = "") => {
  const response = await call("GET", `/api/v1/reservations${query}`, cookie);
  expect(response.status).toBe(200);
  return dataOf<ReservationList>(response);
};
const upcoming = async (cookie = waiter.cookie) => {
  const response = await call("GET", "/api/v1/reservations/upcoming", cookie);
  expect(response.status).toBe(200);
  return dataOf<UpcomingReservations>(response);
};
const names = (rows: ReservationView[]) => rows.map((row) => row.guestName);

describe("the venue's day", () => {
  it("is Addis Ababa's local date, midnight to midnight", async () => {
    const settings = await db.venueSettings.findUnique({ where: { id: 1 } });
    expect(settings?.timezone ?? ADDIS).toBe(ADDIS);
    expect(localDateOf(at("2026-12-27T23:59"), ADDIS)).toBe("2026-12-27");
    expect(localDateOf(at("2026-12-28T00:00"), ADDIS)).toBe("2026-12-28");
    expect(localDay(at("2026-12-27T00:00"), ADDIS)).toEqual({
      start: at("2026-12-27T00:00"),
      end: at("2026-12-28T00:00"),
    });
    // Late in the UTC day is already the next local date.
    expect(localDateOf(new Date("2026-12-27T22:30:00Z"), ADDIS)).toBe("2026-12-28");
  });

  it("puts each reservation in exactly one view", () => {
    const day = localDay(at("2026-12-27T18:30"), ADDIS);
    const now = at("2026-12-27T18:30");
    const view = (from: string, to: string, status: ReservationStatus = "booked") =>
      listViewOf({ startsAt: at(from), endsAt: at(to), status }, day, now);
    expect(view("2026-12-27T20:00", "2026-12-27T23:00")).toBe("today");
    expect(view("2026-12-27T12:00", "2026-12-27T14:00", "completed")).toBe("today");
    expect(view("2026-12-26T22:00", "2026-12-27T02:00", "seated")).toBe("today");
    expect(view("2026-12-26T20:00", "2026-12-27T20:00")).toBe("today");
    expect(view("2026-12-26T20:00", "2026-12-26T23:00")).toBe("past");
    expect(view("2026-12-26T20:00", "2026-12-27T20:00", "cancelled")).toBe("past");
    expect(view("2026-12-28T00:00", "2026-12-28T02:00")).toBe("upcoming");
    expect(view("2026-12-28T00:30", "2026-12-28T02:00", "seated")).toBe("today");
  });
});

describe("GET /reservations", async () => {
  const lounge = await addSection("Lounge", admin.cookie);
  const [l1, l2, l3, l4, l5, l6] = await Promise.all(
    ["L1", "L2", "L3", "L4", "L5", "L6"].map((label) => addTable(lounge.id, label, admin.cookie)),
  );
  const elsewhere = await addSection("Garden", admin.cookie);
  const g1 = await addTable(elsewhere.id, "G1", admin.cookie);

  await book({ tableId: l1!.id }, "2026-12-27T20:00", "2026-12-27T23:00", { guestName: "Henok" });
  await book({ sectionId: lounge.id }, "2026-12-27T19:00", "2026-12-27T21:00", {
    guestName: "Rahel",
  });
  await book({ tableId: l6!.id }, "2026-12-27T12:00", "2026-12-27T14:00", {
    guestName: "Lunch",
    status: "completed",
  });
  await book({ tableId: l4!.id }, "2026-12-27T17:00", "2026-12-27T19:00", {
    guestName: "Called off",
    status: "cancelled",
  });
  await book({ tableId: l3!.id }, "2026-12-28T21:00", "2026-12-29T00:00", { guestName: "Nardos" });
  await book({ tableId: l4!.id }, "2026-12-26T20:00", "2026-12-26T22:00", {
    guestName: "Yesterday cancelled",
    status: "cancelled",
  });
  await book({ tableId: l5!.id }, "2026-12-26T21:00", "2026-12-26T23:00", {
    guestName: "Not closed",
  });
  await book({ tableId: g1!.id }, "2026-12-27T20:00", "2026-12-27T22:00", { guestName: "Garden" });
  const inLounge = `&sectionId=${lounge.id}`;

  it("Tonight's list: front desk sees today's reservations in time order with their status", async () => {
    fixClock("2026-12-27T18:30");
    const today = await list(desk.cookie, `?view=today${inLounge}`);
    expect(today.view).toBe("today");
    expect(today.reservations.map((r) => [r.guestName, r.status])).toEqual([
      ["Lunch", "completed"],
      ["Called off", "cancelled"],
      ["Rahel", "booked"],
      ["Henok", "booked"],
    ]);
    expect(today.counts).toEqual({ today: 4, upcoming: 1, past: 2 });
  });

  it("answers Today by default, and the section's place on each row", async () => {
    fixClock("2026-12-27T18:30");
    const today = await list(desk.cookie, `?sectionId=${lounge.id}`);
    expect(today.view).toBe("today");
    const rahel = today.reservations.find((r) => r.guestName === "Rahel")!;
    expect(rahel).toMatchObject({
      place: "section",
      section: { id: lounge.id, name: "Lounge" },
      table: null,
      minutes: 120,
      late: false,
      billId: null,
    });
    const henok = today.reservations.find((r) => r.guestName === "Henok")!;
    expect(henok).toMatchObject({
      place: "table",
      section: { id: lounge.id, name: "Lounge" },
      table: { id: l1!.id, label: "L1" },
      minutes: 180,
    });
  });

  it("lists Coming up in time order and Past newest first, a booked one left unclosed included", async () => {
    fixClock("2026-12-27T18:30");
    expect(names((await list(desk.cookie, `?view=upcoming${inLounge}`)).reservations)).toEqual([
      "Nardos",
    ]);
    const past = await list(desk.cookie, `?view=past${inLounge}`);
    expect(past.reservations.map((r) => [r.guestName, r.status])).toEqual([
      ["Not closed", "booked"],
      ["Yesterday cancelled", "cancelled"],
    ]);
  });

  it("filters by section, counts included", async () => {
    fixClock("2026-12-27T18:30");
    const garden = await list(desk.cookie, `?view=today&sectionId=${elsewhere.id}`);
    expect(names(garden.reservations)).toEqual(["Garden"]);
    expect(garden.counts).toEqual({ today: 1, upcoming: 0, past: 0 });
    const all = await list(desk.cookie, "?view=today");
    expect(names(all.reservations)).toEqual(expect.arrayContaining(["Henok", "Garden"]));
  });

  it("Today keeps a seated reservation from before midnight", async () => {
    await book({ tableId: l2!.id }, "2026-12-27T22:00", "2026-12-28T02:00", {
      guestName: "Late party",
      status: "seated",
    });
    fixClock("2026-12-28T00:30");
    const today = await list(desk.cookie, `?view=today${inLounge}`);
    // Henok's window ended at 23:00 and nobody closed it: it moved to Past.
    // Nardos, booked for the 28th, is today's now.
    expect(today.reservations.map((r) => [r.guestName, r.status])).toEqual([
      ["Late party", "seated"],
      ["Nardos", "booked"],
    ]);
    expect(today.reservations[0]!.billId).toEqual(expect.any(String));
    const past = await list(desk.cookie, `?view=past${inLounge}`);
    expect(names(past.reservations)).toEqual([
      "Henok",
      "Rahel",
      "Called off",
      "Lunch",
      "Not closed",
      "Yesterday cancelled",
    ]);
  });

  it("keeps a booked one whose window runs past midnight in Today", async () => {
    fixClock("2026-12-28T00:30");
    const yesterday = await addTable(lounge.id, "L7", admin.cookie);
    await book({ tableId: yesterday.id }, "2026-12-27T23:00", "2026-12-28T01:00", {
      guestName: "Midnight",
    });
    const today = await list(desk.cookie, `?view=today${inLounge}`);
    expect(names(today.reservations)).toContain("Midnight");
    expect(today.reservations.find((r) => r.guestName === "Midnight")!.late).toBe(true);
  });

  it("Waiter's list: the guests' phone numbers are not shown", async () => {
    fixClock("2026-12-27T18:30");
    const forWaiter = await list(waiter.cookie, `?view=today${inLounge}`);
    expect(forWaiter.reservations.length).toBeGreaterThan(0);
    for (const row of forWaiter.reservations) expect(row).not.toHaveProperty("phone");

    for (const { cookie } of [desk, admin]) {
      const rows = (await list(cookie, `?view=today${inLounge}`)).reservations;
      for (const row of rows) expect(row.phone).toBe("+251911223344");
    }
  });

  it("refuses a role without lounge.reservation.view, and a bad query", async () => {
    const cashier = await signedInStaff("cashier", "lists-cashier@example.et");
    const refused = await call("GET", "/api/v1/reservations", cashier.cookie);
    expect(refused.status).toBe(403);
    expect((await call("GET", "/api/v1/reservations", "")).status).toBe(401);

    const bad = await call("GET", "/api/v1/reservations?view=yesterday", desk.cookie);
    expect(bad.status).toBe(422);
    expect((await errorOf(bad)).code).toBe("validation");
    const badSection = await call("GET", "/api/v1/reservations?sectionId=lounge", desk.cookie);
    expect(badSection.status).toBe(422);
  });
});

describe("the late flag", async () => {
  const vip = await addSection("VIP", admin.cookie);
  const [v1, v2, v3] = await Promise.all(
    ["V1", "V2", "V3"].map((label) => addTable(vip.id, label, admin.cookie)),
  );
  const late = await book({ tableId: v1!.id }, "2027-01-05T17:50", "2027-01-05T19:50", {
    guestName: "Late",
  });
  const onTime = await book({ tableId: v2!.id }, "2027-01-05T18:10", "2027-01-05T20:10", {
    guestName: "On time",
  });
  await book({ tableId: v3!.id }, "2027-01-05T17:00", "2027-01-05T20:00", {
    guestName: "Seated",
    status: "seated",
  });
  const inVip = `?view=today&sectionId=${vip.id}`;
  const lateOf = async () =>
    Object.fromEntries(
      (await list(desk.cookie, inVip)).reservations.map((r) => [r.guestName, r.late]),
    );

  it("Late guest: a booked reservation more than 30 minutes past its start is late on the list", async () => {
    fixClock("2027-01-05T18:30");
    expect(await lateOf()).toEqual({ Seated: false, Late: true, "On time": false });
  });

  it("is exactly 30 minutes: not yet late", async () => {
    fixClock("2027-01-05T18:20");
    expect((await lateOf()).Late).toBe(false);
    fixClock("2027-01-05T18:21");
    expect((await lateOf()).Late).toBe(true);
  });

  it("is shown on the board too", async () => {
    fixClock("2027-01-05T18:30");
    const board = await upcoming();
    const of = (id: string) => board.tables.find((t) => t.reservation.id === id)?.reservation;
    expect(of(late.id)?.late).toBe(true);
    expect(of(onTime.id)?.late).toBe(false);
  });
});

describe("GET /reservations/upcoming", async () => {
  const lounge = await addSection("Upper lounge", admin.cookie);
  const terrace = await addSection("Terrace", admin.cookie);
  const tables = Object.fromEntries(
    await Promise.all(
      ["U1", "U2", "U3", "U4", "U5", "U6", "U7"].map(
        async (label) => [label, await addTable(lounge.id, label, admin.cookie)] as const,
      ),
    ),
  );
  const t1 = await addTable(terrace.id, "R1", admin.cookie);
  const tableIds = new Set([...Object.values(tables).map((t) => t.id), t1.id]);
  const sectionIds = new Set([lounge.id, terrace.id]);
  const day = "2027-02-10";
  const local = (time: string) => `${day}T${time}`;

  const saba = await book({ tableId: tables.U2!.id }, local("20:00"), local("23:00"), {
    guestName: "Saba",
    partySize: 6,
  });
  // 4 hours ahead: not on the board yet.
  await book({ tableId: tables.U1!.id }, local("22:30"), "2027-02-11T00:30");
  // Two on one table: the next one only.
  const first = await book({ tableId: tables.U3!.id }, local("19:00"), local("20:00"), {
    guestName: "First",
  });
  await book({ tableId: tables.U3!.id }, local("20:30"), local("21:00"), { guestName: "Second" });
  // Ended unclosed, seated or cancelled: not shown.
  await book({ tableId: tables.U4!.id }, local("16:00"), local("17:00"));
  await book({ tableId: tables.U5!.id }, local("18:00"), local("21:00"), { status: "seated" });
  await book({ tableId: tables.U6!.id }, local("19:00"), local("21:00"), { status: "cancelled" });
  // A removed table is not on the board.
  await book({ tableId: tables.U7!.id }, local("19:00"), local("21:00"));
  await db.diningTable.update({
    where: { id: tables.U7!.id },
    data: { removedAt: at(local("12:00")) },
  });
  // Section bookings: two in the next 3 hours, one later; one on the terrace.
  await book({ sectionId: lounge.id }, local("20:00"), local("22:00"));
  await book({ sectionId: lounge.id }, local("19:00"), local("21:00"));
  await book({ sectionId: lounge.id }, local("23:00"), "2027-02-11T01:00");
  await book({ sectionId: lounge.id }, local("19:30"), local("21:00"), { status: "cancelled" });
  await book({ sectionId: terrace.id }, local("21:00"), local("23:00"));
  const ours = (board: UpcomingReservations) => ({
    tables: board.tables.filter((t) => tableIds.has(t.tableId)),
    sections: board.sections.filter((s) => sectionIds.has(s.sectionId)),
  });

  it("Table booked tonight: at 18:30, U2 booked for 20:00 shows the guest and the party", async () => {
    fixClock(local("18:30"));
    const board = ours(await upcoming());
    expect(board.tables).toEqual([
      {
        tableId: tables.U3!.id,
        reservation: {
          id: first.id,
          guestName: "First",
          partySize: 4,
          startsAt: at(local("19:00")).toISOString(),
          endsAt: at(local("20:00")).toISOString(),
          late: false,
        },
      },
      {
        tableId: tables.U2!.id,
        reservation: {
          id: saba.id,
          guestName: "Saba",
          partySize: 6,
          startsAt: at(local("20:00")).toISOString(),
          endsAt: at(local("23:00")).toISOString(),
          late: false,
        },
      },
    ]);
  });

  it("does not list a booking 4 hours ahead until it is within 3 hours", async () => {
    fixClock(local("18:30"));
    const before = ours(await upcoming());
    expect(before.tables.map((t) => t.tableId)).not.toContain(tables.U1!.id);
    fixClock(local("19:31"));
    const after = ours(await upcoming());
    expect(after.tables.map((t) => t.tableId)).toContain(tables.U1!.id);
  });

  it("counts each section's section bookings in the next 3 hours, with the first start", async () => {
    fixClock(local("18:30"));
    expect(ours(await upcoming()).sections).toEqual([
      { sectionId: lounge.id, count: 2, firstStartsAt: at(local("19:00")).toISOString() },
      { sectionId: terrace.id, count: 1, firstStartsAt: at(local("21:00")).toISOString() },
    ]);
  });

  it("moves to a table's next booking once the first has ended", async () => {
    fixClock(local("20:10"));
    const u3 = ours(await upcoming()).tables.find((t) => t.tableId === tables.U3!.id);
    expect(u3?.reservation.guestName).toBe("Second");
  });

  it("answers waiters, front desk and admin, and refuses others", async () => {
    fixClock(local("18:30"));
    for (const { cookie } of [waiter, desk, admin]) await upcoming(cookie);
    const kitchen = await signedInStaff("kitchen", "lists-kitchen@example.et");
    expect((await call("GET", "/api/v1/reservations/upcoming", kitchen.cookie)).status).toBe(403);
  });

  it("agrees with the pure rule", () => {
    const now = at(local("18:30"));
    const board = upcomingBoard(
      [
        {
          id: "b",
          guestName: "B",
          partySize: 2,
          startsAt: at(local("21:00")),
          endsAt: at(local("22:00")),
          status: "booked",
          sectionId: null,
          tableId: "t",
        },
        {
          id: "a",
          guestName: "A",
          partySize: 2,
          startsAt: at(local("19:00")),
          endsAt: at(local("20:00")),
          status: "booked",
          sectionId: null,
          tableId: "t",
        },
        {
          id: "s",
          guestName: "S",
          partySize: 2,
          startsAt: at(local("21:31")),
          endsAt: at(local("23:00")),
          status: "booked",
          sectionId: "x",
          tableId: null,
        },
      ],
      now,
    );
    expect(board.tables.map((t) => t.reservation.id)).toEqual(["a"]);
    expect(board.sections).toEqual([]);
  });
});
