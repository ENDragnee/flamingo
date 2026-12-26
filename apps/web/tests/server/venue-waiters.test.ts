import type { DiningTableView, ShareEvenlyResult } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, createStaff, get, post, signedInStaff } from "./helpers";
import { addSection, addTable, data, errorOf, put } from "./venue-helpers";

/**
 * Waiter assignment and "Share evenly" (FEATURE-0207, tasks 7.1 and 7.2;
 * venue-layout spec; D9) through the mounted `/api` route, against a real
 * database. The tests run in order: the first has no active waiter yet.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "waiters-boss@example.et");
const lounge = await addSection("Lounge", admin.cookie);
const vip = await addSection("VIP", admin.cookie);
// Lounge comes first on the floor; labels sort naturally within it.
for (const label of ["L10", "L2", "L1"]) await addTable(lounge.id, label, admin.cookie);
for (const label of ["V1", "V2", "V3"]) await addTable(vip.id, label, admin.cookie);

const tables = async () => data<DiningTableView[]>(await get("/api/v1/venue/tables", admin.cookie));
const shareEvenly = () => post("/api/v1/venue/tables/share-evenly", {}, admin.cookie);
const assign = (table: DiningTableView, waiterId: string | null, version = table.version) =>
  put(`/api/v1/venue/tables/${table.id}/waiter`, { waiterId, version }, admin.cookie);
const byLabel = async (label: string) => (await tables()).find((table) => table.label === label)!;

describe("Share evenly", () => {
  it("is refused with no active waiters, and nothing changes", async () => {
    const before = await tables();
    const response = await shareEvenly();
    expect(response.status).toBe(409);
    expect((await errorOf(response)).message).toBe(
      "There are no active waiters to share the tables between",
    );
    expect(await tables()).toEqual(before);
    expect(await auditEntries("venue.tables-shared", admin.id)).toHaveLength(0);
  });

  it("Two waiters, six tables: each waiter is assigned three neighbouring tables", async () => {
    const bethel = await createStaff("waiter", "bethel@example.et");
    const abebe = await createStaff("waiter", "abebe@example.et");
    // Not a waiter, so never given tables.
    await createStaff("cashier", "cashier-share@example.et");

    const response = await shareEvenly();
    expect(response.status).toBe(200);
    const shared = (await data<ShareEvenlyResult>(response)).tables;
    expect(shared.map((table) => [table.label, table.waiter?.id])).toEqual([
      ["L1", abebe.id],
      ["L2", abebe.id],
      ["L10", abebe.id],
      ["V1", bethel.id],
      ["V2", bethel.id],
      ["V3", bethel.id],
    ]);
    expect(await tables()).toEqual(shared);

    const entries = await auditEntries("venue.tables-shared", admin.id);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      entityType: "venue",
      after: { tables: expect.arrayContaining([{ label: "L1", waiter: "abebe" }]) },
    });
  });

  it("splits seven tables 4 and 3, the first waiter taking the extra one", async () => {
    await addTable(vip.id, "V4", admin.cookie);
    const shared = (await data<ShareEvenlyResult>(await shareEvenly())).tables;
    const counts = new Map<string, number>();
    for (const table of shared) {
      counts.set(table.waiter!.name, (counts.get(table.waiter!.name) ?? 0) + 1);
    }
    expect(Object.fromEntries(counts)).toEqual({ abebe: 4, bethel: 3 });
    expect(shared.map((table) => table.waiter!.name)).toEqual([
      "abebe",
      "abebe",
      "abebe",
      "abebe",
      "bethel",
      "bethel",
      "bethel",
    ]);
  });

  it("is refused to anyone without venue.table.assign", async () => {
    const waiter = await signedInStaff("waiter", "nosy-waiter@example.et");
    const response = await post("/api/v1/venue/tables/share-evenly", {}, waiter.cookie);
    expect(response.status).toBe(403);
  });
});

describe("assigning one table", () => {
  it("assigns an active waiter and unassigns, with the version check, audited", async () => {
    const hana = await createStaff("waiter", "hana@example.et");
    const table = await byLabel("V4");

    const assigned = await assign(table, hana.id);
    expect(assigned.status).toBe(200);
    const saved = await data<DiningTableView>(assigned);
    expect(saved.waiter).toEqual({ id: hana.id, name: "hana" });

    const stale = await assign(table, null);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");

    const unassigned = await assign(saved, null);
    expect(unassigned.status).toBe(200);
    expect((await data<DiningTableView>(unassigned)).waiter).toBeNull();

    expect(await auditEntries("venue.waiter-assigned", admin.id)).toHaveLength(1);
    expect(await auditEntries("venue.waiter-unassigned", admin.id)).toHaveLength(1);
  });

  it("refuses a cashier", async () => {
    const cashier = await createStaff("cashier", "cashier-assign@example.et");
    const response = await assign(await byLabel("V3"), cashier.id);
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      code: "validation",
      details: { fields: [{ field: "waiterId", messages: ["Choose an active waiter"] }] },
    });
  });

  it("refuses a deactivated waiter", async () => {
    const gone = await createStaff("waiter", "gone@example.et");
    await db.user.update({ where: { id: gone.id }, data: { banned: true } });
    const table = await byLabel("V3");
    expect((await assign(table, gone.id)).status).toBe(422);
    expect((await byLabel("V3")).waiter?.id).toBe(table.waiter?.id);
  });

  it("refuses an account that does not exist", async () => {
    const table = await byLabel("V3");
    expect((await assign(table, table.id)).status).toBe(422);
  });
});
