import type { DiningTableView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, get, patch, post, signedInStaff } from "./helpers";
import {
  addSection,
  addTable,
  data,
  del,
  errorOf,
  hoursFromNow,
  openBillOn,
  reserve,
} from "./venue-helpers";

/**
 * Tables (FEATURE-0206, tasks 6.2 and 6.3; venue-layout spec, "Tables" and
 * "Table removal"; D7) through the mounted `/api` route, against a real
 * database. Bills and reservations come from test factories: epics 3 and 5
 * own that behaviour.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "tables-boss@example.et");
const vip = await addSection("VIP", admin.cookie);
const lounge = await addSection("Lounge", admin.cookie);

const tables = async () => data<DiningTableView[]>(await get("/api/v1/venue/tables", admin.cookie));
const removeTable = (id: string) => del(`/api/v1/venue/tables/${id}`, admin.cookie);

describe("adding tables", () => {
  it("adds a table with a label, section and seats, audited", async () => {
    const table = await addTable(vip.id, "V1", admin.cookie, 6);
    expect(table).toEqual({
      id: expect.any(String),
      label: "V1",
      sectionId: vip.id,
      seats: 6,
      waiter: null,
      removable: true,
      version: 0,
    });
    const [entry] = await auditEntries("venue.table-created", admin.id);
    expect(entry).toMatchObject({
      entityType: "table",
      entityId: table.id,
      after: { label: "V1" },
    });
  });

  it('Duplicate label: "V1" again, in any case, is not created', async () => {
    const before = await db.diningTable.count();
    const response = await post(
      "/api/v1/venue/tables",
      { label: "v1", sectionId: lounge.id, seats: 2 },
      admin.cookie,
    );
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      code: "conflict",
      message: "Table label already exists",
    });
    expect(await db.diningTable.count()).toBe(before);
  });

  it("gives every table its own random QR code, not derived from the label", async () => {
    const made = [];
    // A space is never in a code, so none can hold a label by chance.
    for (const label of ["Q 1", "Q 2", "Q 3", "Q 4", "Q 5"]) {
      made.push(await addTable(lounge.id, label, admin.cookie));
    }
    const rows = await db.diningTable.findMany({
      where: { id: { in: made.map((table) => table.id) } },
      select: { label: true, qrCode: true },
    });
    const codes = rows.map((row) => row.qrCode);
    expect(new Set(codes).size).toBe(codes.length);
    for (const { label, qrCode } of rows) {
      expect(qrCode).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(qrCode).not.toContain(label);
    }
  });

  it("refuses a section that does not exist or was removed", async () => {
    const patio = await addSection("Patio", admin.cookie);
    await del(`/api/v1/venue/sections/${patio.id}`, admin.cookie);
    const response = await post(
      "/api/v1/venue/tables",
      { label: "P1", sectionId: patio.id, seats: 2 },
      admin.cookie,
    );
    expect(response.status).toBe(422);
  });

  it("lists tables by section order, then label in natural order", async () => {
    await addTable(vip.id, "V10", admin.cookie);
    await addTable(vip.id, "V2", admin.cookie);
    const labels = (await tables()).map((table) => table.label);
    expect(labels.indexOf("V2")).toBeLessThan(labels.indexOf("V10"));
    expect(labels.indexOf("V10")).toBeLessThan(labels.indexOf("Q 1"));
  });
});

describe("editing and moving tables", () => {
  it("moves a table to another section with the version check", async () => {
    const table = await addTable(vip.id, "M1", admin.cookie);
    const moved = await patch(
      `/api/v1/venue/tables/${table.id}`,
      { label: "L9", sectionId: lounge.id, seats: 8, version: table.version },
      admin.cookie,
    );
    expect(moved.status).toBe(200);
    expect(await data<DiningTableView>(moved)).toMatchObject({
      label: "L9",
      sectionId: lounge.id,
      seats: 8,
      version: 1,
    });

    const stale = await patch(
      `/api/v1/venue/tables/${table.id}`,
      { label: "L8", sectionId: lounge.id, seats: 8, version: table.version },
      admin.cookie,
    );
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect(await auditEntries("venue.table-updated", admin.id)).toHaveLength(1);
  });

  it("refuses a label another live table has", async () => {
    const table = await addTable(vip.id, "E1", admin.cookie);
    const response = await patch(
      `/api/v1/venue/tables/${table.id}`,
      { label: "V1", sectionId: vip.id, seats: 4, version: table.version },
      admin.cookie,
    );
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe("Table label already exists");
  });
});

describe("removing tables", () => {
  it("Remove an occupied table: with an open bill the table stays and the remove action is disabled", async () => {
    const table = await addTable(vip.id, "B1", admin.cookie);
    await openBillOn(table.id, admin.id);

    expect((await tables()).find((row) => row.id === table.id)).toMatchObject({ removable: false });
    const response = await removeTable(table.id);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe(
      "This table has an open bill or a reservation that has not ended",
    );
    expect((await tables()).map((row) => row.id)).toContain(table.id);
  });

  it("refuses a table with a future reservation, and with one under way", async () => {
    const later = await addTable(vip.id, "R1", admin.cookie);
    await reserve(later.id, admin.id, { startsAt: hoursFromNow(24), endsAt: hoursFromNow(26) });
    const now = await addTable(vip.id, "R2", admin.cookie);
    await reserve(now.id, admin.id, {
      startsAt: hoursFromNow(-1),
      endsAt: hoursFromNow(1),
      status: "seated",
    });

    for (const table of [later, now]) {
      expect((await tables()).find((row) => row.id === table.id)).toMatchObject({
        removable: false,
      });
      expect((await removeTable(table.id)).status).toBe(409);
    }
  });

  it("removes a table whose reservations ended or were cancelled, softly", async () => {
    const table = await addTable(vip.id, "R3", admin.cookie);
    await reserve(table.id, admin.id, { startsAt: hoursFromNow(-5), endsAt: hoursFromNow(-3) });
    await reserve(table.id, admin.id, {
      startsAt: hoursFromNow(5),
      endsAt: hoursFromNow(7),
      status: "cancelled",
    });
    expect((await tables()).find((row) => row.id === table.id)).toMatchObject({ removable: true });

    const response = await removeTable(table.id);
    expect(response.status).toBe(200);
    expect((await tables()).map((row) => row.id)).not.toContain(table.id);
    expect(await db.diningTable.findUnique({ where: { id: table.id } })).toMatchObject({
      removedAt: expect.any(Date),
    });
    expect(await auditEntries("venue.table-removed", admin.id)).toHaveLength(1);
    expect((await removeTable(table.id)).status).toBe(404);

    // A removed table's label may be used again.
    await addTable(vip.id, "R3", admin.cookie);
  });

  it("removes a table whose bill was paid", async () => {
    const table = await addTable(vip.id, "B2", admin.cookie);
    const bill = await openBillOn(table.id, admin.id);
    await db.bill.update({
      where: { id: bill.id },
      data: { status: "paid", closedAt: new Date() },
    });
    expect((await removeTable(table.id)).status).toBe(200);
  });
});
