import type { BillPaymentView, ChargeableRoom } from "@waldo/contracts";
import { createDisabledRedis } from "@waldo/redis";
import { newId } from "@waldo/shared";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { roomChargeLimiter } from "@/server/api/inn/room-charge";
import { redis } from "@/server/redis";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { call, dataOf, errorOf, listen, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Charge to room (FEATURE-0606, tasks 6.1 to 6.4; guest-folio spec "Charge
 * to room", "Confirm the guest", "Posting a room charge"; room-bookings spec
 * "Waiter views a room charge"; EPIC-06/D19, D22 to D24) through the
 * mounted `/api` route, against a real database. The stays are made as rows,
 * as check-in (FEATURE-0604) would leave them.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const admin = await signedInStaff("admin", "rc-boss@example.et");
const cashier = await signedInStaff("cashier", "rc-cashier@example.et");
const waiter = await signedInStaff("waiter", "rc-waiter@example.et");
const other = await signedInStaff("waiter", "rc-other@example.et");
const bartender = await signedInStaff("bartender", "rc-bar@example.et");
const kitchen = await signedInStaff("kitchen", "rc-kitchen@example.et");
const desk = await signedInStaff("front_desk", "rc-desk@example.et");
const housekeeper = await signedInStaff("housekeeping", "rc-house@example.et");

vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-27T07:00:00+03:00"));
const day = await openDay(cashier.cookie, 0);
vi.restoreAllMocks();

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const section = await addSection("Terrace", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

const deskUser = await db.user.findUniqueOrThrow({ where: { email: "rc-desk@example.et" } });
const roomType = await db.roomType.create({
  data: { name: "Deluxe Double", maxGuests: 2, nightlyRate: 350_000 },
});
let roomCount = 100;
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

type StayStatus = "booked" | "checked_in" | "checked_out";

/** A room with a stay in it, as check-in leaves it: `checked_in` with an open folio. */
async function stay(
  fullName = "Ahmed Ali",
  options: { status?: StayStatus; folio?: "open" | "closed" | "none" } = {},
) {
  const status = options.status ?? "checked_in";
  const room = await db.room.create({
    data: { number: String(++roomCount), floor: 1, roomTypeId: roomType.id },
  });
  const guest = await db.guest.create({
    data: {
      fullName,
      surname: fullName.split(" ").at(-1)!,
      phone: "+251911223344",
      idDocumentType: "passport",
      idNumber: "EP1234567",
    },
  });
  const now = new Date();
  const booking = await db.booking.create({
    data: {
      guestId: guest.id,
      roomTypeId: roomType.id,
      roomId: room.id,
      guests: 1,
      checkInDate: date("2026-12-26"),
      checkOutDate: date("2026-12-29"),
      createdById: deskUser.id,
      status,
      ...(status !== "booked" && { checkedInAt: now, checkedInById: deskUser.id }),
      ...(status === "checked_out" && { checkedOutAt: now, checkedOutById: deskUser.id }),
    },
  });
  const folioState = options.folio ?? (status === "booked" ? "none" : "open");
  const folio =
    folioState === "none"
      ? null
      : await db.folio.create({
          data: {
            bookingId: booking.id,
            status: folioState,
            ...(folioState === "closed" && { closedAt: now }),
          },
        });
  return { room, guest, booking, folio };
}

/** A table bill of the waiter's with one round served, and its whole part. */
async function servedBill(lines: [string, number][] = [[beer.serveId, 2]]) {
  const table = await addTable(section.id, `R${newId().slice(-6)}`, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, lines, cookies);
  const view = await viewOf(bill.id, waiter.cookie);
  return { table, bill, part: view.parts[0]! };
}

const chargeable = (cookie: string) => call("GET", "/api/v1/inn/rooms/chargeable", cookie);
const charge = (
  partId: string,
  input: { roomId: string; surname: string; tip?: number },
  cookie = waiter.cookie,
  key?: string,
) => call("POST", `/api/v1/bill-parts/${partId}/room-charge`, cookie, input, key);
const linesOf = (folioId: string) =>
  db.folioLine.findMany({ where: { folioId }, orderBy: { postedAt: "asc" } });

describe("Which rooms (6.1)", () => {
  it("Room not occupied: only rooms with a checked-in guest and an open folio are offered", async () => {
    const inHouse = await stay("Ahmed Ali");
    const arriving = await stay("Sara Bekele", { status: "booked" });
    const gone = await stay("Liya Haile", { status: "checked_out", folio: "closed" });
    const closed = await stay("Abel Tesfaye", { folio: "closed" });
    const empty = await db.room.create({
      data: { number: String(++roomCount), floor: 2, roomTypeId: roomType.id },
    });

    const response = await chargeable(waiter.cookie);
    expect(response.status).toBe(200);
    const rooms = await dataOf<ChargeableRoom[]>(response);
    const ids = rooms.map((room) => room.roomId);
    expect(ids).toContain(inHouse.room.id);
    for (const room of [arriving.room, gone.room, closed.room, empty]) {
      expect(ids).not.toContain(room.id);
    }
  });

  it("answers the room's id and number and nothing about the guest", async () => {
    const inHouse = await stay("Hana Girma");
    const rooms = await dataOf<ChargeableRoom[]>(await chargeable(bartender.cookie));
    expect(rooms.find((room) => room.roomId === inHouse.room.id)).toEqual({
      roomId: inHouse.room.id,
      number: inHouse.room.number,
    });
    const text = JSON.stringify(rooms);
    expect(text).not.toContain("Girma");
    expect(text).not.toContain("+251911223344");
    expect(text).not.toContain("EP1234567");
  });

  it("is the cashier's, the waiter's and the bartender's, not housekeeping's", async () => {
    expect((await chargeable(cashier.cookie)).status).toBe(200);
    expect((await chargeable(desk.cookie)).status).toBe(403);
    expect((await chargeable(housekeeper.cookie)).status).toBe(403);
  });
});

describe("The charge (6.2)", () => {
  it("Surname in other letters' case: 'ALI' for Ahmed Ali is accepted and posts one line", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { bill, part } = await servedBill();
    const { heard, stop } = listen(["floor", "cashier", "frontdesk"]);

    const response = await charge(part.id, { roomId: room.id, surname: "  ALI " });
    stop();
    expect(response.status).toBe(201);
    const view = await dataOf<BillPaymentView>(response);
    expect(view).toMatchObject({ bill: { status: "paid" }, due: 0, paid: 24_000, tips: 0 });
    expect(view.parts[0]!.payments[0]).toMatchObject({
      method: "room",
      entry: "room_charge",
      amount: 24_000,
      tip: 0,
    });

    const [line, ...rest] = await linesOf(folio!.id);
    expect(rest).toEqual([]);
    expect(line).toMatchObject({
      kind: "room_charge",
      amount: 24_000,
      paymentId: view.parts[0]!.payments[0]!.id,
      postedById: view.parts[0]!.payments[0]!.takenBy.id,
      businessDayId: day.id,
    });
    expect(line!.description).toBe(bill.table!.label);

    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "bill.changed", id: bill.id }],
        ["frontdesk", { type: "folio.changed", id: folio!.id }],
      ]),
    );
  });

  it("Waiter views a room charge: the answer has no guest name, phone or ID", async () => {
    const { room } = await stay("Meron Tadesse");
    const { part } = await servedBill();
    const response = await charge(part.id, { roomId: room.id, surname: "tadesse" });
    expect(response.status).toBe(201);
    const text = await response.text();
    expect(text).not.toContain("Meron");
    expect(text).not.toContain("Tadesse");
    expect(text).not.toContain("+251911223344");
    expect(text).not.toContain("EP1234567");
  });

  it("Wrong surname: refused on `surname`, the part stays due and the folio unchanged", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { bill, part } = await servedBill();

    const response = await charge(part.id, { roomId: room.id, surname: "Kebede" });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe("validation");
    expect(error.details).toEqual({
      fields: [
        { field: "surname", messages: ["That surname does not match the guest in this room."] },
      ],
    });

    const view = await viewOf(bill.id, waiter.cookie);
    expect(view.parts[0]).toMatchObject({ id: part.id, status: "due", payments: [] });
    expect(view.bill.status).toBe("open");
    expect(await linesOf(folio!.id)).toEqual([]);
    expect(await db.payment.count({ where: { billPartId: part.id } })).toBe(0);
  });

  it("Split bill with room charge: one line for that part, and the bill closes with the cash part", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { bill } = await servedBill([[beer.serveId, 5]]);
    const split = await call("POST", `/api/v1/bills/${bill.id}/split`, waiter.cookie, {
      mode: "even",
      parts: 2,
    });
    expect(split.status).toBe(200);
    const [first, second] = (await dataOf<BillPaymentView>(split)).parts;

    const charged = await charge(first!.id, { roomId: room.id, surname: "Ali" });
    expect(charged.status).toBe(201);
    expect((await dataOf<BillPaymentView>(charged)).bill.status).toBe("open");
    const paid = await payCash(second!.id, waiter.cookie);
    expect(paid.bill.status).toBe("paid");

    const lines = await linesOf(folio!.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ amount: first!.amountDue });
    expect(lines[0]!.description).toBe(`${bill.table!.label} · part 1 of 2`);
  });

  it("Tip on a room charge: a 900 ETB bill with a 100 ETB tip posts one 1,000 ETB line; the tip is the owner's", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { bill, part } = await servedBill([[tibs.serveId, 2]]);
    expect(part.amountDue).toBe(90_000);

    // The cashier takes it: the tip is still the bill owner's.
    const response = await charge(
      part.id,
      { roomId: room.id, surname: "ali", tip: 10_000 },
      cashier.cookie,
    );
    expect(response.status).toBe(201);
    const view = await dataOf<BillPaymentView>(response);
    expect(view).toMatchObject({ bill: { status: "paid" }, paid: 90_000, tips: 10_000 });

    const [line] = await linesOf(folio!.id);
    expect(line).toMatchObject({ kind: "room_charge", amount: 100_000 });
    expect(line!.description).toBe(`${bill.table!.label} · tip 100 ETB`);
    const payment = await db.payment.findFirstOrThrow({ where: { billPartId: part.id } });
    expect(payment).toMatchObject({ amount: 90_000, tip: 10_000, method: "room" });
    const owner = await db.bill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(owner.ownerId).not.toBe(payment.takenById);
  });

  it("a room with no checked-in guest is `room_not_occupied`, and an unknown room is not found", async () => {
    const { room } = await stay("Sara Bekele", { status: "booked" });
    const closed = await stay("Abel Tesfaye", { folio: "closed" });
    const { part } = await servedBill();

    for (const roomId of [room.id, closed.room.id]) {
      const response = await charge(part.id, { roomId, surname: "Bekele" });
      expect(response.status).toBe(409);
      expect((await errorOf(response)).details).toMatchObject({ reason: "room_not_occupied" });
    }
    expect((await charge(part.id, { roomId: newId(), surname: "Ali" })).status).toBe(404);
    expect((await charge(newId(), { roomId: room.id, surname: "Ali" })).status).toBe(404);
  });

  it("refuses another waiter's bill, a paid part, and a part with nothing to pay", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { part } = await servedBill();
    const refused = await charge(part.id, { roomId: room.id, surname: "Ali" }, other.cookie);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).details).toMatchObject({ reason: "not_owner" });

    await payCash(part.id, waiter.cookie);
    expect((await charge(part.id, { roomId: room.id, surname: "Ali" })).status).toBe(409);

    const free = await servedBill();
    await db.billPart.update({ where: { id: free.part.id }, data: { amountDue: 0 } });
    const nothing = await charge(free.part.id, { roomId: room.id, surname: "Ali" });
    expect(nothing.status).toBe(422);
    expect((await errorOf(nothing)).details).toMatchObject({
      fields: [{ field: "partId", messages: [expect.any(String)] }],
    });
    expect(await linesOf(folio!.id)).toEqual([]);
  });
});

describe("Too many wrong surnames (6.3)", () => {
  it("five wrong surnames refuse charges to the room for 15 minutes, even with the right surname", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const neighbour = await stay("Hana Girma");
    const { part } = await servedBill();

    for (let i = 0; i < 4; i++) {
      expect((await charge(part.id, { roomId: room.id, surname: "Kebede" })).status).toBe(422);
    }
    const fifth = await charge(part.id, { roomId: room.id, surname: "Kebede" });
    expect(fifth.status).toBe(429);
    expect((await errorOf(fifth)).code).toBe("rate_limited");
    const retryAfter = Number(fifth.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(14 * 60);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);

    const right = await charge(part.id, { roomId: room.id, surname: "Ali" });
    expect(right.status).toBe(429);
    expect(await linesOf(folio!.id)).toEqual([]);

    // Another room is counted apart.
    const next = await charge(part.id, { roomId: neighbour.room.id, surname: "Girma" });
    expect(next.status).toBe(201);
  });

  it("a right surname counts nothing", async () => {
    const { room } = await stay("Ahmed Ali");
    // Three wrong and six right: were the right ones counted, the fifth would refuse.
    for (let i = 0; i < 3; i++) {
      const { part } = await servedBill();
      expect((await charge(part.id, { roomId: room.id, surname: "Kebede" })).status).toBe(422);
      expect((await charge(part.id, { roomId: room.id, surname: "Ali" })).status).toBe(201);
      const next = await servedBill();
      expect((await charge(next.part.id, { roomId: room.id, surname: "Ali" })).status).toBe(201);
    }
  });
});

const clients = {
  "the in-process client": () =>
    createDisabledRedis({ keyPrefix: "flamingo-test", environment: "test" }),
  "the app's client": () => redis(),
};

describe.each(Object.entries(clients))("the wrong-surname limit on %s", (_name, make) => {
  const client = make();
  const limiter = roomChargeLimiter(() => client);

  it("allows four wrong surnames, refuses on the fifth for 15 minutes, and looking counts nothing", async () => {
    const roomId = newId();
    for (let i = 0; i < 20; i++) expect((await limiter.check(roomId)).allowed).toBe(true);
    for (let i = 0; i < 4; i++) {
      expect(await limiter.wrongSurname(roomId)).toEqual({ allowed: true, retryAfterMs: 0 });
    }
    const fifth = await limiter.wrongSurname(roomId);
    expect(fifth.allowed).toBe(false);
    expect(fifth.retryAfterMs).toBeGreaterThan(14 * 60_000);
    expect(fifth.retryAfterMs).toBeLessThanOrEqual(15 * 60_000);
    const look = await limiter.check(roomId);
    expect(look.allowed).toBe(false);
    expect(look.retryAfterMs).toBeGreaterThan(14 * 60_000);
    // Each room is counted apart.
    expect((await limiter.check(newId())).allowed).toBe(true);
  });
});

describe("the wrong-surname limit's 15 minutes", () => {
  it("ends: the room takes charges again once they have passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const client = createDisabledRedis({ keyPrefix: "flamingo-test", environment: "test" });
      const limiter = roomChargeLimiter(() => client);
      const roomId = newId();
      for (let i = 0; i < 5; i++) await limiter.wrongSurname(roomId);
      expect((await limiter.check(roomId)).allowed).toBe(false);
      vi.advanceTimersByTime(14 * 60_000);
      expect((await limiter.check(roomId)).allowed).toBe(false);
      vi.advanceTimersByTime(60_001);
      expect((await limiter.check(roomId)).allowed).toBe(true);
      // The old wrong surnames have expired too: one more is not a block.
      expect((await limiter.wrongSurname(roomId)).allowed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("The route (6.4)", () => {
  it("a replayed charge posts one line and answers the same", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { part } = await servedBill();
    const key = newId();

    const first = await charge(part.id, { roomId: room.id, surname: "Ali" }, waiter.cookie, key);
    expect(first.status).toBe(201);
    const again = await charge(part.id, { roomId: room.id, surname: "Ali" }, waiter.cookie, key);
    expect(again.status).toBe(201);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await again.json()).toEqual(await first.json());

    expect(await linesOf(folio!.id)).toHaveLength(1);
    expect(await db.payment.count({ where: { billPartId: part.id } })).toBe(1);
  });

  it("audits the charge as `folio.posted` with the room, the bill, the amount and the tip", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { bill, part } = await servedBill();
    expect((await charge(part.id, { roomId: room.id, surname: "Ali", tip: 5_000 })).status).toBe(
      201,
    );

    const waiterId = (await db.user.findUniqueOrThrow({ where: { email: "rc-waiter@example.et" } }))
      .id;
    const entries = (await auditEntries("folio.posted", waiterId)).filter(
      (candidate) => candidate.entityId === folio!.id,
    );
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry).toMatchObject({ entityType: "folio", outcome: "success" });
    expect(entry!.after).toMatchObject({
      room: room.number,
      billId: bill.id,
      partId: part.id,
      amount: 24_000,
      tip: 5_000,
    });
  });

  it("Inn switched off: the rooms and the charge are refused, and answer again once it is on", async () => {
    const { room, folio } = await stay("Ahmed Ali");
    const { part } = await servedBill();
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);

    expect((await chargeable(waiter.cookie)).status).toBe(403);
    const refused = await charge(part.id, { roomId: room.id, surname: "Ali" });
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).code).toBe("forbidden");
    expect(await linesOf(folio!.id)).toEqual([]);

    const flag = await db.featureFlag.findUniqueOrThrow({ where: { key: "inn" } });
    expect(
      (await putFlag("inn", { defaultValue: true, version: flag.version }, admin.cookie)).status,
    ).toBe(200);
    expect((await chargeable(waiter.cookie)).status).toBe(200);
    expect((await charge(part.id, { roomId: room.id, surname: "Ali" })).status).toBe(201);
  });
});
