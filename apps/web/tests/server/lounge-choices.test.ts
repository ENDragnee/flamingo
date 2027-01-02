import type { BookingSection, ReservationView, ServingWaiter } from "@waldo/contracts";
import { bookingPlaces, servingWaiters } from "@waldo/core/lounge";
import { lockActiveWaiter } from "@waldo/core/staff";
import { withTx } from "@waldo/db";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { post, putFlag, signedInStaff } from "./helpers";
import { book, localDate } from "./lounge-booking-helpers";
import { call, dataOf, errorOf } from "./service-helpers";
import { addSection, addTable, del, hoursFromNow, openBillOn, reserve } from "./venue-helpers";

/**
 * What the booking form and the seat dialog choose from (FEATURE-0502 task
 * 2.9, FEATURE-0503 task 3.7; EPIC-05/D3, D8, D12) through the mounted
 * `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const PLACES = "/api/v1/reservations/places";
const WAITERS = "/api/v1/reservations/waiters";

const admin = await signedInStaff("admin", "choice-boss@example.et");
const desk = await signedInStaff("front_desk", "choice-desk@example.et");
const abel = await signedInStaff("waiter", "choice-abel@example.et");
const hana = await signedInStaff("waiter", "choice-hana@example.et");
const cashier = await signedInStaff("cashier", "choice-cashier@example.et");
const kitchen = await signedInStaff("kitchen", "choice-kitchen@example.et");

const terrace = await addSection("Terrace", admin.cookie);
const lounge = await addSection("Lounge", admin.cookie);
const t10 = await addTable(terrace.id, "T10", admin.cookie, 2);
const t2 = await addTable(terrace.id, "T2", admin.cookie, 4);
const l1 = await addTable(lounge.id, "L1", admin.cookie, 6);

const read = async <T>(path: string, cookie: string): Promise<T> => {
  const response = await call("GET", path, cookie);
  expect(response.status).toBe(200);
  return dataOf<T>(response);
};

describe("GET /reservations/places", () => {
  const expected = [
    {
      id: terrace.id,
      name: "Terrace",
      tables: [
        { id: t2.id, label: "T2", seats: 4 },
        { id: t10.id, label: "T10", seats: 2 },
      ],
    },
    { id: lounge.id, name: "Lounge", tables: [{ id: l1.id, label: "L1", seats: 6 }] },
  ];

  it("answers front desk, waiters and admin with the floor in order, and nothing else of it", async () => {
    await openBillOn(t2.id, abel.id);
    for (const { cookie } of [desk, abel, admin]) {
      // `toEqual` on the whole answer: no bill, waiter or QR code beside the fields.
      expect(await read(PLACES, cookie)).toStrictEqual(expected);
    }
  });

  it("leaves removed tables and sections out, and keeps an empty section", async () => {
    const garden = await addSection("Garden", admin.cookie);
    const gone = await addTable(lounge.id, "L9", admin.cookie);
    const withBoth = await read<BookingSection[]>(PLACES, desk.cookie);
    expect(withBoth.find(({ id }) => id === lounge.id)?.tables.map(({ id }) => id)).toContain(
      gone.id,
    );
    expect(withBoth.at(-1)).toEqual({ id: garden.id, name: "Garden", tables: [] });

    expect((await del(`/api/v1/venue/tables/${gone.id}`, admin.cookie)).status).toBeLessThan(300);
    expect((await del(`/api/v1/venue/sections/${garden.id}`, admin.cookie)).status).toBeLessThan(
      300,
    );
    expect(await read(PLACES, desk.cookie)).toStrictEqual(expected);
  });

  it("gives front desk a table they can then book", async () => {
    const [section] = await read<BookingSection[]>(PLACES, desk.cookie);
    const table = section!.tables[0]!;
    const response = await book(
      { tableId: table.id, date: localDate(3), time: "20:00" },
      desk.cookie,
    );
    expect(response.status).toBe(201);
    expect((await dataOf<ReservationView>(response)).table).toEqual(table);
  });
});

describe("GET /reservations/waiters", () => {
  it("answers front desk, waiters and admin with the active waiters' ids and names only", async () => {
    const names = await db.user.findMany({
      where: { id: { in: [abel.id, hana.id] } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    });
    for (const { cookie } of [desk, abel, admin]) {
      expect(await read(WAITERS, cookie)).toStrictEqual(names);
    }
  });

  it("leaves out a deactivated waiter and one given another role, as seating refuses them", async () => {
    const left = await signedInStaff("waiter", "choice-left@example.et");
    const moved = await signedInStaff("waiter", "choice-moved@example.et");
    const ids = async () =>
      (await read<ServingWaiter[]>(WAITERS, desk.cookie)).map(({ id }) => id).sort();
    expect(await ids()).toEqual([abel.id, hana.id, left.id, moved.id].sort());

    expect((await post(`/api/v1/staff/${left.id}/deactivate`, {}, admin.cookie)).status).toBe(200);
    await db.user.update({ where: { id: moved.id }, data: { role: "bartender" } });
    const listed = await ids();
    expect(listed).toEqual([abel.id, hana.id].sort());

    // Everyone on the staff: listed exactly when seating takes them as `ownerId`.
    for (const { id } of await db.user.findMany({ select: { id: true } })) {
      const accepted = await withTx(db, (tx) => lockActiveWaiter(tx, id));
      expect({ id, accepted: accepted !== null }).toEqual({ id, accepted: listed.includes(id) });
    }
  });

  it("gives front desk a waiter they can seat an unassigned table with", async () => {
    // Seating needs an open business day; the bill of the places test opened one.
    expect(await db.businessDay.count({ where: { status: "open" } })).toBe(1);
    const guest = await reserve(l1.id, desk.id, {
      startsAt: hoursFromNow(1),
      endsAt: hoursFromNow(3),
    });
    const [waiter] = await read<ServingWaiter[]>(WAITERS, desk.cookie);
    const response = await call("POST", `/api/v1/reservations/${guest.id}/seat`, desk.cookie, {
      tableId: l1.id,
      ownerId: waiter!.id,
    });
    expect(response.status).toBe(200);
    const { billId } = await dataOf<ReservationView>(response);
    expect((await db.bill.findUniqueOrThrow({ where: { id: billId! } })).ownerId).toBe(waiter!.id);
  });
});

describe("who may not read them", () => {
  it.each([PLACES, WAITERS])("%s refuses other roles and the signed out", async (path) => {
    for (const { cookie } of [cashier, kitchen]) {
      const response = await call("GET", path, cookie);
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("forbidden");
    }
    expect((await call("GET", path, "")).status).toBe(401);
  });

  it("each use case checks its own permission before it reads", async () => {
    const asked: string[] = [];
    const ctx = {
      actor: {},
      access: {
        assert: (_: unknown, permission: string) => {
          asked.push(permission);
          throw new Error("refused");
        },
      },
    } as never;
    await expect(bookingPlaces(ctx)).rejects.toThrow("refused");
    await expect(servingWaiters(ctx)).rejects.toThrow("refused");
    expect(asked).toEqual(["lounge.reservation.book", "lounge.reservation.seat"]);
  });

  it("front desk still can't read the table board or the staff", async () => {
    expect((await call("GET", "/api/v1/floor", desk.cookie)).status).toBe(403);
    expect((await call("GET", "/api/v1/staff", desk.cookie)).status).toBe(403);
  });

  // Last: it switches the module off for everyone.
  it("refuses everyone while the lounge flag is off", async () => {
    expect((await putFlag("lounge", { defaultValue: false }, admin.cookie)).status).toBe(200);
    for (const path of [PLACES, WAITERS]) {
      for (const { cookie } of [desk, abel, admin]) {
        expect((await call("GET", path, cookie)).status).toBe(403);
      }
    }
  });
});
