import type { BillView, CurrentDay, DiningTableView } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { call, dataOf, errorOf, listen, openBill, openDay, openTab } from "./service-helpers";
import { addSection, addTable, put } from "./venue-helpers";

/**
 * The business day and bills (FEATURE-0302, tasks 2.1 to 2.4; table-service
 * spec; EPIC-03/D1 to D3, D9) through the mounted `/api` route, against a
 * real database. The tests run in order: the first runs before the day is
 * open.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "bills-boss@example.et");
const cashier = await signedInStaff("cashier", "bills-cashier@example.et");
const abebe = await signedInStaff("waiter", "bills-abebe@example.et");
const hana = await signedInStaff("waiter", "bills-hana@example.et");
const bartender = await signedInStaff("bartender", "bills-bar@example.et");
await db.role.create({
  data: {
    key: "report_viewer",
    name: "Report viewer",
    permissions: { create: [{ permission: "reporting.report.view" }] },
  },
});
const viewer = await signedInStaff("report_viewer", "bills-viewer@example.et");
const housekeeper = await signedInStaff("housekeeping", "bills-hk@example.et");

const lounge = await addSection("Lounge", admin.cookie);
const [l1, l2, l3, l4, l5] = await Promise.all(
  ["L1", "L2", "L3", "L4", "L5"].map((label) => addTable(lounge.id, label, admin.cookie)),
);
const assign = async (table: DiningTableView, waiterId: string) => {
  const response = await put(
    `/api/v1/venue/tables/${table.id}/waiter`,
    { waiterId, version: table.version },
    admin.cookie,
  );
  expect(response.status).toBe(200);
};
// L3 belongs to Hana.
await assign(l3!, hana.id);

const bills = (tableId: string) => db.bill.count({ where: { tableId, status: "open" } });

describe("Bills need an open business day", () => {
  it("First waiter in before the cashier: no bill, and the waiter is told to ask the cashier", async () => {
    expect(await dataOf<CurrentDay>(await call("GET", "/api/v1/day", abebe.cookie))).toBeNull();

    const response = await call("POST", "/api/v1/bills", abebe.cookie, { tableId: l1!.id });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "The day has not been opened yet. Ask the cashier.",
      details: { reason: "day_not_open" },
    });
    expect(await bills(l1!.id)).toBe(0);

    const tab = await call("POST", "/api/v1/tabs", bartender.cookie, { tabName: "Yonas" });
    expect(tab.status).toBe(409);
    expect(await db.bill.count()).toBe(0);
  });

  it("tells a report viewer that no day is open, and does not let them open one", async () => {
    const response = await call("GET", "/api/v1/day", viewer.cookie);
    expect(response.status).toBe(200);
    expect(await dataOf<CurrentDay>(response)).toBeNull();
    expect((await call("POST", "/api/v1/day", viewer.cookie, { openingFloat: 0 })).status).toBe(
      403,
    );
    expect(await db.businessDay.count()).toBe(0);
  });

  it("is opened by the cashier with the float in santim, audited, and signalled", async () => {
    expect((await call("POST", "/api/v1/day", abebe.cookie, { openingFloat: 0 })).status).toBe(403);

    const { heard, stop } = listen(["cashier", "floor"]);
    const day = await openDay(cashier.cookie, 150_000);
    stop();
    expect(day).toMatchObject({
      status: "open",
      openingFloat: 150_000,
      openedBy: { id: cashier.id },
    });
    expect((await db.businessDay.findUniqueOrThrow({ where: { id: day.id } })).openingFloat).toBe(
      150_000,
    );
    expect(heard).toEqual([
      ["cashier", { type: "day.changed", id: day.id }],
      ["floor", { type: "day.changed", id: day.id }],
    ]);
    const [entry] = await auditEntries("day.opened", cashier.id);
    expect(entry).toMatchObject({
      entityType: "business-day",
      entityId: day.id,
      after: { openingFloat: 150_000 },
    });

    expect(await dataOf<CurrentDay>(await call("GET", "/api/v1/day", abebe.cookie))).toEqual(day);
  });

  it("is read by a report viewer while reports are on, and by nobody without a permission for it", async () => {
    const read = (cookie: string) => call("GET", "/api/v1/day", cookie);
    expect(await dataOf<CurrentDay>(await read(viewer.cookie))).toEqual(
      await dataOf<CurrentDay>(await read(cashier.cookie)),
    );
    expect((await read(housekeeper.cookie)).status).toBe(403);

    expect((await putFlag("reporting", { defaultValue: false }, admin.cookie)).status).toBe(200);
    expect((await read(viewer.cookie)).status).toBe(403);
    expect((await read(cashier.cookie)).status).toBe(200);
    expect(
      (await putFlag("reporting", { defaultValue: true, version: 0 }, admin.cookie)).status,
    ).toBe(200);
    expect((await read(viewer.cookie)).status).toBe(200);
  });

  it("refuses a second open day", async () => {
    const response = await call("POST", "/api/v1/day", cashier.cookie, { openingFloat: 0 });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe("The day is already open");
    expect(await db.businessDay.count({ where: { status: "open" } })).toBe(1);
  });

  it("refuses a negative float", async () => {
    const response = await call("POST", "/api/v1/day", cashier.cookie, { openingFloat: -1 });
    expect(response.status).toBe(422);
  });
});

describe("Open a table bill", () => {
  it("opens a bill on an unassigned table, owned by the waiter, and signals floor and cashier", async () => {
    const { heard, stop } = listen(["cashier", "floor"]);
    const response = await call("POST", "/api/v1/bills", abebe.cookie, { tableId: l1!.id });
    stop();
    expect(response.status).toBe(201);
    const bill = await dataOf<BillView>(response);
    expect(bill).toMatchObject({
      kind: "table",
      status: "open",
      table: { id: l1!.id, label: "L1" },
      tabName: null,
      owner: { id: abebe.id, name: "bills-abebe" },
      total: 0,
      pendingTotal: 0,
      rounds: [],
    });
    expect(heard).toEqual([
      ["floor", { type: "bill.changed", id: bill.id }],
      ["cashier", { type: "bill.changed", id: bill.id }],
    ]);
  });

  it("Table already has a bill: the existing bill is shown instead of a new one", async () => {
    const first = await openBill(l1!.id, abebe.cookie);
    const { heard, stop } = listen(["cashier", "floor"]);
    const response = await call("POST", "/api/v1/bills", abebe.cookie, { tableId: l1!.id });
    stop();
    expect(response.status).toBe(200);
    expect((await dataOf<BillView>(response)).id).toBe(first.id);
    expect(await bills(l1!.id)).toBe(1);
    expect(heard).toEqual([]);
  });

  it("Table assigned to another waiter: shown as locked and no bill is opened", async () => {
    const response = await call("POST", "/api/v1/bills", abebe.cookie, { tableId: l3!.id });
    expect(response.status).toBe(403);
    expect(await errorOf(response)).toMatchObject({
      message: "This table is assigned to another waiter",
      details: { reason: "table_locked" },
    });
    expect(await bills(l3!.id)).toBe(0);

    // Hana, its waiter, may.
    expect((await call("POST", "/api/v1/bills", hana.cookie, { tableId: l3!.id })).status).toBe(
      201,
    );
  });

  it("two waiters opening one table at once get the same bill", async () => {
    const [a, b] = await Promise.all([
      call("POST", "/api/v1/bills", abebe.cookie, { tableId: l2!.id }),
      call("POST", "/api/v1/bills", hana.cookie, { tableId: l2!.id }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const [billA, billB] = await Promise.all([dataOf<BillView>(a), dataOf<BillView>(b)]);
    expect(billA.id).toBe(billB.id);
    expect(await bills(l2!.id)).toBe(1);
  });

  it("refuses a bartender, an unknown table and a removed one", async () => {
    expect(
      (await call("POST", "/api/v1/bills", bartender.cookie, { tableId: l4!.id })).status,
    ).toBe(403);
    expect((await call("POST", "/api/v1/bills", abebe.cookie, { tableId: newId() })).status).toBe(
      404,
    );
    const removed = await addTable(lounge.id, "L9", admin.cookie);
    await db.diningTable.update({ where: { id: removed.id }, data: { removedAt: new Date() } });
    expect(
      (await call("POST", "/api/v1/bills", abebe.cookie, { tableId: removed.id })).status,
    ).toBe(404);
  });
});

describe("Open a tab", () => {
  it("Bartender opens a tab at the counter: the tab is owned by that bartender", async () => {
    const { heard, stop } = listen(["cashier", "floor"]);
    const tab = await openTab("Yonas", bartender.cookie);
    stop();
    expect(tab).toMatchObject({
      kind: "tab",
      tabName: "Yonas",
      table: null,
      owner: { id: bartender.id },
    });
    expect(heard).toEqual([
      ["floor", { type: "bill.changed", id: tab.id }],
      ["cashier", { type: "bill.changed", id: tab.id }],
    ]);
    const read = await call("GET", `/api/v1/bills/${tab.id}`, bartender.cookie);
    expect(await dataOf<BillView>(read)).toEqual(tab);
  });

  it("needs a guest name, and a waiter may open one too", async () => {
    const response = await call("POST", "/api/v1/tabs", bartender.cookie, { tabName: "  " });
    expect(response.status).toBe(422);
    expect((await openTab("Meron", abebe.cookie)).owner.id).toBe(abebe.id);
  });

  it("is refused to a cashier", async () => {
    expect((await call("POST", "/api/v1/tabs", cashier.cookie, { tabName: "X" })).status).toBe(403);
  });
});

describe("Move a tab to a table", () => {
  it("Guest moves from the bar to the lounge: L2's bill keeps the earlier rounds and the tab is gone", async () => {
    const tab = await openTab("Yonas", bartender.cookie);
    // An earlier round, written straight to the database: rounds are FEATURE-0303's.
    await db.round.create({
      data: { id: newId(), billId: tab.id, seq: 1, status: "pending", createdById: bartender.id },
    });

    const { heard, stop } = listen(["cashier", "floor"]);
    const response = await call("POST", `/api/v1/tabs/${tab.id}/move`, bartender.cookie, {
      tableId: l5!.id,
    });
    stop();
    expect(response.status).toBe(200);
    const moved = await dataOf<BillView>(response);
    expect(moved).toMatchObject({
      id: tab.id,
      kind: "table",
      table: { id: l5!.id, label: "L5" },
      rounds: [{ seq: 1, status: "pending" }],
    });
    expect(heard).toEqual([
      ["floor", { type: "bill.changed", id: tab.id }],
      ["cashier", { type: "bill.changed", id: tab.id }],
    ]);
    expect(await db.bill.count({ where: { kind: "tab", id: tab.id } })).toBe(0);
  });

  it("moving onto a table that just got a bill returns 'That table already has a bill'", async () => {
    const tab = await openTab("Sara", bartender.cookie);
    await openBill(l4!.id, abebe.cookie);
    const response = await call("POST", `/api/v1/tabs/${tab.id}/move`, bartender.cookie, {
      tableId: l4!.id,
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe("That table already has a bill");
    expect((await db.bill.findUniqueOrThrow({ where: { id: tab.id } })).kind).toBe("tab");
  });

  it("is for the tab's owner only, and onto a table the owner may use", async () => {
    const tab = await openTab("Dawit", bartender.cookie);
    const free = await addTable(lounge.id, "L6", admin.cookie);

    const notOwner = await call("POST", `/api/v1/tabs/${tab.id}/move`, abebe.cookie, {
      tableId: free.id,
    });
    expect(notOwner.status).toBe(403);
    expect((await errorOf(notOwner)).message).toBe("Only the bill's owner can do this");

    // A bartender may use only unassigned tables.
    await assign(free, hana.id);
    const assigned = await call("POST", `/api/v1/tabs/${tab.id}/move`, bartender.cookie, {
      tableId: free.id,
    });
    expect(assigned.status).toBe(403);
    expect((await errorOf(assigned)).message).toBe("This table is assigned to another waiter");
  });

  it("refuses a bill that is no longer a tab", async () => {
    const bill = await openBill(l1!.id, abebe.cookie);
    const response = await call("POST", `/api/v1/tabs/${bill.id}/move`, abebe.cookie, {
      tableId: l3!.id,
    });
    // L3 is Hana's: the table rule answers first.
    expect(response.status).toBe(403);
    const free = await addTable(lounge.id, "L7", admin.cookie);
    const again = await call("POST", `/api/v1/tabs/${bill.id}/move`, abebe.cookie, {
      tableId: free.id,
    });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("record_changed");
  });
});
