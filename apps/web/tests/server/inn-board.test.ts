import type {
  BookingList,
  BookingListEntry,
  BookingStatus,
  RoomBoardView,
  RoomStatus,
} from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { signedInStaff } from "./helpers";
import { call, dataOf, errorOf } from "./service-helpers";

/**
 * The room board and the Bookings screen's lists (FEATURE-0608, tasks 8.1
 * and 8.2; room-bookings spec "Room board", "Morning view", "Overdue
 * departure"; EPIC-06/D3, D21, D22) through the mounted `/api` route,
 * against a real database, with a fixed clock. Booking and check-in are
 * other features', so the rooms, bookings and folios are written straight
 * to the database here.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** An instant on the venue's clock in Addis Ababa (UTC+3), the default timezone. */
const at = (local: string) => new Date(`${local}:00+03:00`);
const fixClock = (local: string) => vi.spyOn(clock, "now").mockReturnValue(at(local));
const date = (day: string) => new Date(`${day}T00:00:00.000Z`);

await db.role.create({
  data: {
    key: "board_viewer",
    name: "Board viewer",
    permissions: { create: [{ permission: "inn.room.view" }] },
  },
});
const admin = await signedInStaff("admin", "board-boss@example.et");
const desk = await signedInStaff("front_desk", "board-desk@example.et");
const housekeeper = await signedInStaff("housekeeping", "board-hk@example.et");
const viewer = await signedInStaff("board_viewer", "board-viewer@example.et");

const deluxe = await db.roomType.create({
  data: { name: "Deluxe Double", maxGuests: 2, nightlyRate: 350_000 },
});
const twin = await db.roomType.create({
  data: { name: "Twin", maxGuests: 2, nightlyRate: 200_000 },
});

const room = (
  number: string,
  roomTypeId: string,
  status: RoomStatus = "ready",
  extra: { outOfOrderNote?: string; removedAt?: Date } = {},
) =>
  db.room.create({
    data: { number, floor: Number(number[0]), roomTypeId, status, ...extra },
  });

const r101 = await room("101", deluxe.id, "occupied");
const r102 = await room("102", deluxe.id);
const r103 = await room("103", deluxe.id, "dirty");
await room("104", deluxe.id, "out_of_order", { outOfOrderNote: "Leak" });
const r201 = await room("201", twin.id, "occupied");
await room("202", twin.id, "cleaning");
// A removed room is not on the board.
await room("105", deluxe.id, "ready", { removedAt: at("2026-12-01T10:00") });

let phones = 0;
/** A booking written to the database, with the fields its status needs (`booking_stay_shape`). */
async function book(
  fullName: string,
  from: string,
  to: string,
  {
    roomTypeId = deluxe.id,
    roomId = null,
    status = "booked",
    endedAt,
    checkedOutAt,
  }: {
    roomTypeId?: string;
    roomId?: string | null;
    status?: BookingStatus;
    endedAt?: Date;
    checkedOutAt?: Date;
  } = {},
) {
  phones += 1;
  const guest = await db.guest.create({
    data: {
      fullName,
      surname: fullName.split(" ").at(-1)!,
      phone: `+2519110000${String(phones).padStart(2, "0")}`,
    },
  });
  const stayed = status === "checked_in" || status === "checked_out";
  return db.booking.create({
    data: {
      id: newId(),
      guestId: guest.id,
      roomTypeId,
      roomId,
      guests: 1,
      checkInDate: date(from),
      checkOutDate: date(to),
      status,
      createdById: desk.id,
      ...(stayed && { checkedInAt: at(`${from}T15:00`), checkedInById: desk.id }),
      ...(status === "checked_out" && {
        checkedOutAt: checkedOutAt ?? at(`${to}T10:00`),
        checkedOutById: desk.id,
      }),
      ...(endedAt && { endedAt }),
    },
  });
}

/** An open folio with a night line for each of `nights` at `rate`. */
async function folioFor(bookingId: string, nights: string[], rate: number) {
  const folio = await db.folio.create({ data: { bookingId } });
  for (const night of nights) {
    await db.folioLine.create({
      data: {
        folioId: folio.id,
        kind: "night",
        description: `Night of ${night}`,
        amount: rate,
        nightDate: date(night),
      },
    });
  }
  return folio;
}

// The morning of 14 December: today is the 14th, the night in progress the 13th.
const ahmed = await book("Ahmed Ali", "2026-12-12", "2026-12-14", {
  roomId: r101.id,
  status: "checked_in",
});
await folioFor(ahmed.id, ["2026-12-12", "2026-12-13"], 350_000);
const sara = await book("Sara Bekele", "2026-12-13", "2026-12-17", {
  roomTypeId: twin.id,
  roomId: r201.id,
  status: "checked_in",
});
await folioFor(sara.id, ["2026-12-13"], 200_000);
const yonas = await book("Yonas Kebede", "2026-12-14", "2026-12-16", { roomId: r102.id });
const mulu = await book("Mulu Haile", "2026-12-13", "2026-12-15");
const kebede = await book("Kebede Tesfaye", "2026-12-11", "2026-12-13", { roomTypeId: twin.id });
const hana = await book("Hana Girma", "2026-12-20", "2026-12-22");
// Three more Deluxe arrivals on the 20th: four bookings for three rooms (104 is out of order).
const extras: { id: string }[] = [];
for (const name of ["Eden One", "Eden Two", "Eden Three"]) {
  extras.push(await book(name, "2026-12-20", "2026-12-21"));
}
const abebe = await book("Abebe Worku", "2026-12-10", "2026-12-12", {
  roomId: r103.id,
  status: "checked_out",
  checkedOutAt: at("2026-12-12T10:30"),
});
await db.folio.create({
  data: { bookingId: abebe.id, status: "closed", closedAt: at("2026-12-12T10:30") },
});
const lily = await book("Lily Tadesse", "2026-12-18", "2026-12-19", {
  status: "cancelled",
  endedAt: at("2026-12-11T09:00"),
});
const tom = await book("Tom Alemu", "2026-12-12", "2026-12-13", {
  status: "no_show",
  endedAt: at("2026-12-13T12:00"),
});

const board = async (cookie = desk.cookie) => {
  const response = await call("GET", "/api/v1/inn/board", cookie);
  expect(response.status).toBe(200);
  return dataOf<RoomBoardView>(response);
};
const list = async (query: string, cookie = desk.cookie) => {
  const response = await call("GET", `/api/v1/inn/bookings${query}`, cookie);
  expect(response.status).toBe(200);
  return dataOf<BookingList>(response);
};
const names = (rows: { guestName: string }[]) => rows.map((row) => row.guestName);

describe("the room board", () => {
  it("marks the stays due out today and the bookings due to arrive (Morning view)", async () => {
    fixClock("2026-12-14T09:00");
    const view = await board();

    expect(view).toMatchObject({
      today: "2026-12-14",
      currentNight: "2026-12-13",
      checkInTime: "14:00",
      checkOutTime: "11:00",
      counts: {
        inHouse: 2,
        arrivals: 2,
        dueOut: 1,
        needsCleaning: 2,
        outOfOrder: 1,
        vacantReady: 1,
      },
    });
    // Every live room, by floor and number; the removed 105 is not there.
    expect(view.rooms.map((row) => [row.number, row.status])).toEqual([
      ["101", "occupied"],
      ["102", "ready"],
      ["103", "dirty"],
      ["104", "out_of_order"],
      ["201", "occupied"],
      ["202", "cleaning"],
    ]);
    const byNumber = Object.fromEntries(view.rooms.map((row) => [row.number, row]));
    expect(byNumber["101"]).toMatchObject({
      roomType: { id: deluxe.id, name: "Deluxe Double" },
      stay: {
        bookingId: ahmed.id,
        guestName: "Ahmed Ali",
        checkOutDate: "2026-12-14",
        dueOut: true,
        overdue: false,
        balance: 700_000,
      },
      arrival: null,
    });
    expect(byNumber["201"]?.stay).toMatchObject({
      dueOut: false,
      overdue: false,
      balance: 200_000,
    });
    expect(byNumber["102"]).toMatchObject({
      stay: null,
      arrival: { bookingId: yonas.id, guestName: "Yonas Kebede", late: false },
    });
    expect(byNumber["104"]).toMatchObject({ outOfOrderNote: "Leak", stay: null, arrival: null });

    // Arrivals: by room, by type, late and not closed, oldest check-in first.
    expect(
      view.arrivals.map(({ guestName, room: assigned, late, notClosed }) => ({
        guestName,
        room: assigned?.number ?? null,
        late,
        notClosed,
      })),
    ).toEqual([
      { guestName: "Kebede Tesfaye", room: null, late: false, notClosed: true },
      { guestName: "Mulu Haile", room: null, late: true, notClosed: false },
      { guestName: "Yonas Kebede", room: "102", late: false, notClosed: false },
    ]);
    expect(view.departures).toEqual([
      expect.objectContaining({
        id: ahmed.id,
        guestName: "Ahmed Ali",
        room: { id: r101.id, number: "101" },
        dueOut: true,
        overdue: false,
      }),
    ]);
    // No contact on the board (D22).
    expect(JSON.stringify(view)).not.toContain("+2519110000");
  });

  it("marks the room overdue once the check-out time has passed (Overdue departure)", async () => {
    fixClock("2026-12-14T12:00");
    const view = await board();
    expect(view.currentNight).toBe("2026-12-14");
    const r = view.rooms.find((row) => row.number === "101");
    expect(r?.stay).toMatchObject({ dueOut: true, overdue: true });
    expect(view.departures).toEqual([expect.objectContaining({ id: ahmed.id, overdue: true })]);
    // Mulu, booked from the 13th, is still arriving; Kebede's stay is long over.
    expect(names(view.arrivals)).toEqual(["Kebede Tesfaye", "Mulu Haile", "Yonas Kebede"]);
  });

  it("lists the nights a type has more bookings than rooms in the next 30", async () => {
    fixClock("2026-12-14T09:00");
    const view = await board();
    expect(view.overbooked).toEqual([
      {
        roomType: { id: deluxe.id, name: "Deluxe Double" },
        nights: [{ date: "2026-12-20", over: 1 }],
      },
    ]);
    // Past the horizon is not checked.
    fixClock("2026-11-01T09:00");
    expect((await board()).overbooked).toEqual([]);
  });

  it("shows the balance only to a holder of inn.folio.manage", async () => {
    fixClock("2026-12-14T09:00");
    const forViewer = await board(viewer.cookie);
    const stay = forViewer.rooms.find((row) => row.number === "101")?.stay;
    expect(stay).toMatchObject({ bookingId: ahmed.id, dueOut: true });
    expect(stay).not.toHaveProperty("balance");
    expect(
      (await board(admin.cookie)).rooms.find((row) => row.number === "101")?.stay?.balance,
    ).toBe(700_000);
  });

  it("is refused without inn.room.view", async () => {
    const response = await call("GET", "/api/v1/inn/board", housekeeper.cookie);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("forbidden");
  });
});

describe("the booking lists", () => {
  const rowOf = (rows: BookingListEntry[], id: string) => rows.find((row) => row.id === id);

  it("lists the arrivals, a late one and one not closed, with the phone", async () => {
    fixClock("2026-12-14T09:00");
    const { view, bookings, nextCursor } = await list("?view=arrivals");
    expect(view).toBe("arrivals");
    expect(nextCursor).toBeNull();
    expect(names(bookings)).toEqual(["Kebede Tesfaye", "Mulu Haile", "Yonas Kebede"]);
    expect(rowOf(bookings, kebede.id)).toMatchObject({ notClosed: true, late: false });
    expect(rowOf(bookings, mulu.id)).toMatchObject({
      late: true,
      notClosed: false,
      room: null,
      roomType: { id: deluxe.id, name: "Deluxe Double" },
      balance: null,
      endedAt: null,
    });
    expect(rowOf(bookings, yonas.id)).toMatchObject({
      room: { id: r102.id, number: "102" },
      checkInDate: "2026-12-14",
      checkOutDate: "2026-12-16",
      status: "booked",
    });
    expect(bookings.every((row) => /^\+2519110000\d\d$/.test(row.phone))).toBe(true);
    // Arrivals is the default view.
    expect(names((await list("")).bookings)).toEqual(names(bookings));
  });

  it("lists the guests in house and those due out, with their balance", async () => {
    fixClock("2026-12-14T09:00");
    const inHouse = await list("?view=in_house");
    expect(names(inHouse.bookings)).toEqual(["Ahmed Ali", "Sara Bekele"]);
    expect(rowOf(inHouse.bookings, ahmed.id)).toMatchObject({
      balance: 700_000,
      dueOut: true,
      overdue: false,
      phone: "+251911000001",
    });
    expect(rowOf(inHouse.bookings, sara.id)).toMatchObject({ balance: 200_000, dueOut: false });

    const departures = await list("?view=departures");
    expect(names(departures.bookings)).toEqual(["Ahmed Ali"]);
    fixClock("2026-12-14T12:00");
    expect((await list("?view=departures")).bookings[0]).toMatchObject({ overdue: true });
  });

  it("lists the bookings coming up, by check-in date", async () => {
    fixClock("2026-12-14T09:00");
    const { bookings } = await list("?view=upcoming");
    expect(bookings.map((row) => row.id)).toEqual([hana, ...extras].map((row) => row.id).sort());
    expect(bookings.every((row) => row.checkInDate === "2026-12-20")).toBe(true);
  });

  it("lists the past newest end first, with when each ended", async () => {
    fixClock("2026-12-14T09:00");
    const { bookings, nextCursor } = await list("?view=past");
    expect(nextCursor).toBeNull();
    expect(bookings.map(({ guestName, status, endedAt }) => [guestName, status, endedAt])).toEqual([
      ["Tom Alemu", "no_show", at("2026-12-13T12:00").toISOString()],
      ["Abebe Worku", "checked_out", at("2026-12-12T10:30").toISOString()],
      ["Lily Tadesse", "cancelled", at("2026-12-11T09:00").toISOString()],
    ]);
    expect(rowOf(bookings, abebe.id)).toMatchObject({ balance: 0 });
    expect(rowOf(bookings, tom.id)).toMatchObject({ balance: null });
    expect(rowOf(bookings, lily.id)).toMatchObject({ balance: null });
  });

  it("searches the guest's name, surname, phone and room number", async () => {
    fixClock("2026-12-14T09:00");
    const search = async (view: string, q: string) =>
      names((await list(`?view=${view}&q=${encodeURIComponent(q)}`)).bookings);
    expect(await search("in_house", "ahmed")).toEqual(["Ahmed Ali"]);
    expect(await search("in_house", "BEKELE")).toEqual(["Sara Bekele"]);
    expect(await search("in_house", "201")).toEqual(["Sara Bekele"]);
    expect(await search("in_house", "+251911000002")).toEqual(["Sara Bekele"]);
    // A local number finds the guest saved with the country code.
    expect(await search("in_house", "0911 000 001")).toEqual(["Ahmed Ali"]);
    expect(await search("arrivals", "mulu")).toEqual(["Mulu Haile"]);
    expect(await search("past", "worku")).toEqual(["Abebe Worku"]);
    // The wildcards are taken literally.
    expect(await search("in_house", "%")).toEqual([]);
    expect(await search("in_house", "_")).toEqual([]);
    expect(await search("arrivals", "ahmed")).toEqual([]);
  });

  it("pages the past 50 at a time with a cursor", async () => {
    fixClock("2026-12-14T09:00");
    for (let i = 0; i < 55; i += 1) {
      await book(`Old Guest ${i}`, "2026-11-01", "2026-11-02", {
        status: "cancelled",
        endedAt: new Date(at("2026-11-01T09:00").getTime() - i * 60_000),
      });
    }
    const first = await list("?view=past");
    expect(first.bookings).toHaveLength(50);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await list(`?view=past&cursor=${first.nextCursor}`);
    expect(second.bookings).toHaveLength(8);
    expect(second.nextCursor).toBeNull();

    const all = [...first.bookings, ...second.bookings];
    expect(new Set(all.map((row) => row.id)).size).toBe(58);
    const ends = all.map((row) => row.endedAt!);
    expect(ends).toEqual([...ends].sort().reverse());
    expect(names(all).slice(0, 3)).toEqual(["Tom Alemu", "Abebe Worku", "Lily Tadesse"]);
    expect(names(all).at(-1)).toBe("Old Guest 54");
  });

  it("refuses a cursor it did not give", async () => {
    const response = await call(
      "GET",
      "/api/v1/inn/bookings?view=past&cursor=nonsense",
      desk.cookie,
    );
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "cursor" }] },
    });
  });

  it("is refused without inn.booking.manage", async () => {
    for (const { cookie } of [viewer, housekeeper]) {
      const response = await call("GET", "/api/v1/inn/bookings", cookie);
      expect(response.status).toBe(403);
    }
  });
});
