import {
  CLOSED_DAYS_PAGE_SIZE,
  type ClosedDayList,
  type ClosedDayView,
  type DayClosePreview,
} from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { pay, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { call, dataOf, errorOf, listen, menuItem, openDay, openTab } from "./service-helpers";

/**
 * Day close (FEATURE-0406, tasks 6.1 to 6.3; day-close spec; EPIC-04/D7;
 * DEC-0008, DEC-0009) through the mounted `/api` route, against a real
 * database. The tests run in order on one database: the first day is
 * opened, traded, refused and closed, then the next day opens.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "close-boss@example.et");
const cashier = await signedInStaff("cashier", "close-cashier@example.et");
const cashier2 = await signedInStaff("cashier", "close-cashier2@example.et");
const waiter = await signedInStaff("waiter", "close-waiter@example.et");
const bartender = await signedInStaff("bartender", "close-bar@example.et");
const kitchen = await signedInStaff("kitchen", "close-kitchen@example.et");

const banquet = await menuItem(admin.cookie, "Banquet", "bar", 1_000_000);
const wine = await menuItem(admin.cookie, "Wine", "bar", 50_000);
const cookies: Cookies = {
  owner: bartender.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

const preview = async (cookie = cashier.cookie) => {
  const response = await call("GET", "/api/v1/day/close", cookie);
  expect(response.status).toBe(200);
  return dataOf<DayClosePreview>(response);
};
const close = (input: unknown, cookie = cashier.cookie, key?: string) =>
  call("POST", "/api/v1/day/close", cookie, input, key);

let firstDayId = "";
let yonas = "";

describe("Opening float", () => {
  it("Start of day: a new day opened with a 2,000 ETB float expects 2,000 ETB of cash", async () => {
    expect((await errorOf(await call("GET", "/api/v1/day/close", cashier.cookie))).details).toEqual(
      { reason: "day_not_open" },
    );
    const day = await openDay(cashier.cookie, 200_000);
    firstDayId = day.id;
    expect(await preview()).toMatchObject({
      day: { id: day.id, status: "open", openingFloat: 200_000 },
      openBills: [],
      totals: [],
      expectedCash: 200_000,
    });
  });
});

describe("Open bills block day close", () => {
  it("Tab still open: day close is refused and tab 'Yonas' is listed with its owner and total", async () => {
    const tab = await openTab("Yonas", bartender.cookie);
    yonas = tab.id;
    await serveRound(tab.id, [[banquet.serveId, 1]], cookies);

    const listed = await preview();
    expect(listed.openBills).toEqual([
      {
        id: tab.id,
        number: tab.number,
        kind: "tab",
        label: "Yonas",
        owner: { id: bartender.id, name: expect.any(String) },
        total: 1_000_000,
      },
    ]);
    const refused = await close({ countedCash: 200_000 });
    expect(refused.status).toBe(409);
    const error = await errorOf(refused);
    expect(error.message).toBe("Close every bill and tab first: Yonas");
    expect(error.details).toMatchObject({
      reason: "open_bills",
      openBills: [{ label: "Yonas", owner: { id: bartender.id }, total: 1_000_000 }],
    });
    expect((await db.businessDay.findUniqueOrThrow({ where: { id: firstDayId } })).status).toBe(
      "open",
    );
  });

  it("is the cashier's and admin's only", async () => {
    expect((await call("GET", "/api/v1/day/close", waiter.cookie)).status).toBe(403);
    expect((await close({ countedCash: 0 }, waiter.cookie)).status).toBe(403);
    expect((await call("GET", "/api/v1/day/close", admin.cookie)).status).toBe(200);
  });
});

describe("Cash count", () => {
  it("adds up the day's takings by method, overpayments and room aside, cash tips in the drawer", async () => {
    // Yonas pays 10,000 ETB cash with a 400 ETB tip; a card bill 500 ETB with a 50 ETB tip.
    const [part] = (await viewOf(yonas, bartender.cookie)).parts;
    const cash = await pay(
      part!.id,
      { entry: "counter", method: "cash", tip: 40_000 },
      bartender.cookie,
    );
    expect(cash.status).toBe(201);
    const tab = await openTab("Card guest", bartender.cookie);
    await serveRound(tab.id, [[wine.serveId, 1]], cookies);
    const [cardPart] = (await viewOf(tab.id, bartender.cookie)).parts;
    const card = await pay(
      cardPart!.id,
      { entry: "pos", method: "card", reference: "APP-1", tip: 5_000 },
      bartender.cookie,
    );
    expect(card.status).toBe(201);

    expect(await preview()).toMatchObject({
      openBills: [],
      totals: [
        { method: "cash", amount: 1_000_000, tips: 40_000, count: 1 },
        { method: "card", amount: 50_000, tips: 5_000, count: 1 },
      ],
      // 2,000 float + 10,000 cash + 400 cash tip.
      expectedCash: 1_240_000,
    });
  });

  it("Close with a difference and no note: the day does not close until a note is entered", async () => {
    for (const note of [undefined, "  "]) {
      const response = await close({ countedCash: 1_225_000, ...(note !== undefined && { note }) });
      expect(response.status).toBe(422);
      const error = await errorOf(response);
      expect(error.details).toMatchObject({
        fields: [{ field: "note", messages: ["The drawer is short: say why before closing"] }],
        expectedCash: 1_240_000,
        cashDifference: -15_000,
      });
    }
    expect((await db.businessDay.findUniqueOrThrow({ where: { id: firstDayId } })).status).toBe(
      "open",
    );
    expect(await db.dayMethodTotal.count()).toBe(0);
  });

  it("Drawer short: expected 12,400 ETB, counted 12,250 ETB shows the drawer 150 ETB short", async () => {
    const { heard, stop } = listen(["cashier", "floor"]);
    const response = await close({ countedCash: 1_225_000, note: "Gave change twice" });
    stop();
    expect(response.status).toBe(201);
    const closed = await dataOf<ClosedDayView>(response);
    expect(closed).toMatchObject({
      day: { id: firstDayId, status: "closed", openingFloat: 200_000 },
      closedBy: { id: cashier.id },
      expectedCash: 1_240_000,
      countedCash: 1_225_000,
      cashDifference: -15_000,
      note: "Gave change twice",
      totals: [
        { method: "cash", amount: 1_000_000, tips: 40_000, count: 1 },
        { method: "card", amount: 50_000, tips: 5_000, count: 1 },
      ],
    });
    expect(heard).toEqual([
      ["cashier", { type: "day.changed", id: firstDayId }],
      ["floor", { type: "day.changed", id: firstDayId }],
    ]);
    const [entry] = await auditEntries("day.closed", cashier.id);
    expect(entry).toMatchObject({
      entityType: "business-day",
      entityId: firstDayId,
      after: {
        status: "closed",
        expectedCash: 1_240_000,
        countedCash: 1_225_000,
        cashDifference: -15_000,
        note: "Gave change twice",
      },
    });
    expect((await errorOf(await close({ countedCash: 0 }))).details).toEqual({
      reason: "day_not_open",
    });
  });
});

describe("Day close record", () => {
  it("View a closed day: admin sees its totals, cash count, difference and note, read-only", async () => {
    const response = await call("GET", `/api/v1/days/${firstDayId}`, admin.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<ClosedDayView>(response)).toMatchObject({
      day: { id: firstDayId },
      totals: [{ method: "cash" }, { method: "card" }],
      expectedCash: 1_240_000,
      countedCash: 1_225_000,
      cashDifference: -15_000,
      note: "Gave change twice",
    });
    expect((await call("GET", `/api/v1/days/${firstDayId}`, waiter.cookie)).status).toBe(403);
  });

  it("a closed day cannot be changed, its totals neither, and it takes no payment", async () => {
    await expect(
      db.businessDay.update({ where: { id: firstDayId }, data: { closeNote: "Edited" } }),
    ).rejects.toThrow(/business_day_closed_final/);
    await expect(
      db.dayMethodTotal.update({
        where: { businessDayId_method: { businessDayId: firstDayId, method: "cash" } },
        data: { amount: 1 },
      }),
    ).rejects.toThrow(/day_method_total_frozen/);
    const part = await db.billPart.create({
      data: { billId: yonas, index: 2, mode: "even", amountDue: 100 },
    });
    await expect(
      db.payment.create({
        data: {
          billPartId: part.id,
          method: "cash",
          entry: "counter",
          amount: 100,
          takenById: cashier.id,
          businessDayId: firstDayId,
        },
      }),
    ).rejects.toThrow(/payment_on_open_day/);
  });

  it("the next day opens with a new float, and two closes at once give one", async () => {
    const next = await openDay(cashier.cookie, 100_000);
    expect(next.id).not.toBe(firstDayId);
    expect(await preview()).toMatchObject({ day: { id: next.id }, expectedCash: 100_000 });
    expect((await call("GET", `/api/v1/days/${next.id}`, admin.cookie)).status).toBe(404);

    const answers = await Promise.all([
      close({ countedCash: 100_000 }, cashier.cookie),
      close({ countedCash: 100_000 }, cashier2.cookie),
    ]);
    const statuses = answers.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect(statuses[1]).toBe(409);
    const loser = answers.find((r) => r.status === 409)!;
    expect(["record_changed", "conflict"]).toContain((await errorOf(loser)).code);
    const closed = await db.businessDay.findUniqueOrThrow({ where: { id: next.id } });
    expect(closed).toMatchObject({ status: "closed", cashDifference: 0, closeNote: null });
    expect(await db.dayMethodTotal.count({ where: { businessDayId: next.id } })).toBe(0);
  });

  it("a repeated close with the same key replays the first answer", async () => {
    await openDay(cashier.cookie, 0);
    const first = await close({ countedCash: 0 }, cashier.cookie, "close-day-3");
    const again = await close({ countedCash: 0 }, cashier.cookie, "close-day-3");
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
  });
});

describe("The closed days", () => {
  const list = (cookie: string, query = "") => call("GET", `/api/v1/days${query}`, cookie);

  it("lists them newest first with their counts, for the cashier and admin, without the open day", async () => {
    const open = await openDay(cashier.cookie, 0);
    for (const cookie of [cashier.cookie, admin.cookie]) {
      const response = await list(cookie);
      expect(response.status).toBe(200);
      const { days, nextCursor } = await dataOf<ClosedDayList>(response);
      expect(nextCursor).toBeNull();
      expect(days).toHaveLength(3);
      expect(days.map((day) => day.id)).not.toContain(open.id);
      const numbers = days.map((day) => day.number);
      expect(numbers).toEqual([...numbers].sort((a, b) => b - a));
      // Only what the list shows: no float, totals or note.
      expect(days.at(-1)).toEqual({
        id: firstDayId,
        number: expect.any(Number),
        businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        closedAt: expect.any(String),
        closedBy: { id: cashier.id, name: expect.any(String) },
        expectedCash: 1_240_000,
        countedCash: 1_225_000,
        cashDifference: -15_000,
      });
    }
  });

  it("is refused to everyone else, and to nobody signed in", async () => {
    const desk = await signedInStaff("front_desk", "close-desk@example.et");
    const housekeeper = await signedInStaff("housekeeping", "close-hk@example.et");
    for (const person of [waiter, bartender, kitchen, desk, housekeeper]) {
      expect((await list(person.cookie)).status).toBe(403);
    }
    expect((await list("")).status).toBe(401);
  });

  it("pages by 50, each day once, and refuses a cursor it did not give", async () => {
    const at = new Date("2026-01-01T20:00:00Z");
    await db.businessDay.createMany({
      data: Array.from({ length: CLOSED_DAYS_PAGE_SIZE }, () => ({
        businessDate: new Date("2026-01-01T00:00:00Z"),
        status: "closed" as const,
        openingFloat: 0,
        openedAt: at,
        openedById: cashier.id,
        closedAt: at,
        closedById: cashier.id,
        expectedCash: 0,
        countedCash: 0,
        cashDifference: 0,
      })),
    });
    const first = await dataOf<ClosedDayList>(await list(cashier.cookie));
    expect(first.days).toHaveLength(CLOSED_DAYS_PAGE_SIZE);
    expect(first.nextCursor).not.toBeNull();
    const second = await dataOf<ClosedDayList>(
      await list(cashier.cookie, `?cursor=${first.nextCursor}`),
    );
    expect(second.days).toHaveLength(3);
    expect(second.nextCursor).toBeNull();
    const ids = [...first.days, ...second.days].map((day) => day.id);
    expect(new Set(ids).size).toBe(CLOSED_DAYS_PAGE_SIZE + 3);

    const otherList = Buffer.from(JSON.stringify({ k: "paid-bills", n: 1 })).toString("base64url");
    for (const cursor of ["nonsense", "", otherList]) {
      const refused = await list(cashier.cookie, `?cursor=${cursor}`);
      expect(refused.status).toBe(422);
      expect((await errorOf(refused)).details).toMatchObject({ fields: [{ field: "cursor" }] });
    }
  });
});
