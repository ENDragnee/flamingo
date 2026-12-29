import type {
  DiningTableView,
  RealtimeEvent,
  RealtimeTopic,
  RoleView,
  TableQrCode,
} from "@waldo/contracts";
import { tableQrCodeSchema } from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { guestCall, tableWithQr } from "./calls-helpers";
import { auditEntries, createStaff, get, ORIGIN, post, signedInStaff, signIn } from "./helpers";
import { addSection, addTable, data, del, errorOf } from "./venue-helpers";

/**
 * Table QR codes (FEATURE-0806, tasks 6.1 and 6.2; public-site spec, "Table
 * QR codes" and "No table picking on the public site"; EPIC-08/D19) through
 * the mounted `/api` route, against a real database and the memory
 * realtime. Run with `TEST_REDIS_URL` too: the guest's call goes through the
 * Redis rate limit and idempotency store then.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "qr-boss@example.et");
const waiter = await signedInStaff("waiter", "qr-waiter@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor", "cashier"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

const listCodes = (cookie = admin.cookie) => get("/api/v1/venue/tables/qr-codes", cookie);
const codes = async () => data<TableQrCode[]>(await listCodes());
const replace = (id: string, version: number, cookie = admin.cookie) =>
  post(`/api/v1/venue/tables/${id}/qr-code`, { version }, cookie);
const codeOf = async (id: string) =>
  (await db.diningTable.findUniqueOrThrow({ where: { id }, select: { qrCode: true } })).qrCode;
const entryOf = async (id: string) => (await codes()).find((entry) => entry.id === id);

/** Each test's guest calls come from an address of their own (the per-IP budget). */
let address = 0;
const nextAddress = () => `198.51.100.${(address += 1)}`;

describe("POST /api/v1/venue/tables/{id}/qr-code", () => {
  it("gives the table a new code and answers its new link, as the list has it", async () => {
    const table = await tableWithQr("R1", admin.cookie);
    const before = await entryOf(table.id);

    const response = await replace(table.id, table.version);
    expect(response.status).toBe(200);
    const entry = await data<TableQrCode>(response);
    expect(() => tableQrCodeSchema.strict().parse(entry)).not.toThrow();
    const code = await codeOf(table.id);
    expect(code).not.toBe(table.qrCode);
    expect(entry).toEqual({
      ...before,
      link: `${ORIGIN}/t/${code}`,
      qrIssuedAt: expect.any(String),
      version: table.version + 1,
    });
    expect(new Date(entry.qrIssuedAt).getTime()).toBeGreaterThan(
      new Date(before!.qrIssuedAt).getTime(),
    );
    expect(await entryOf(table.id)).toEqual(entry);
  });

  it("Old QR after replacement: the old code's call is 404, the new code's is answered", async () => {
    const table = await tableWithQr("R2", admin.cookie);
    expect((await guestCall(table.qrCode, nextAddress())).status).toBe(200);

    expect((await replace(table.id, table.version)).status).toBe(200);
    const fresh = await codeOf(table.id);

    const old = await guestCall(table.qrCode, nextAddress());
    expect(old.status).toBe(404);
    expect(await errorOf(old)).toEqual({ code: "not_found", message: "No such table" });
    // The old code is not kept: it matches no table, removed or not.
    expect(await db.diningTable.count({ where: { qrCode: table.qrCode } })).toBe(0);

    const current = await guestCall(fresh, nextAddress());
    expect(current.status).toBe(200);
    expect(await data(current)).toEqual({ message: "A waiter is on the way" });
    // The call made before the replacement stays open, and is the one call.
    expect(await db.tableCall.count({ where: { tableId: table.id, status: "open" } })).toBe(1);
  });

  it("Call with a made-up code: refused, and no call reaches waiters", async () => {
    const calls = await db.tableCall.count();
    const made = await guestCall("AAAAAAAAAAAAAAAAAAAAAA", nextAddress());
    expect(made.status).toBe(404);
    expect(await errorOf(made)).toEqual({ code: "not_found", message: "No such table" });
    expect(await db.tableCall.count()).toBe(calls);
  });

  it("Waiter replaces a code: refused, and the code is unchanged", async () => {
    const table = await tableWithQr("R3", admin.cookie);
    heard.length = 0;
    const response = await replace(table.id, table.version, waiter.cookie);
    expect(response.status).toBe(403);
    expect(await codeOf(table.id)).toBe(table.qrCode);
    expect(await auditEntries("venue.table-qr-replaced", waiter.id)).toEqual([]);
    expect(heard).toEqual([]);
  });

  it("refuses a stale version as record_changed, and keeps the code", async () => {
    const table = await tableWithQr("R4", admin.cookie);
    expect((await replace(table.id, table.version)).status).toBe(200);
    const current = await codeOf(table.id);
    heard.length = 0;

    const stale = await replace(table.id, table.version);
    expect(stale.status).toBe(409);
    expect((await errorOf(stale)).code).toBe("record_changed");
    expect(await codeOf(table.id)).toBe(current);
    expect(heard).toEqual([]);
  });

  it("answers not_found for a removed table, and for an id that is no table's", async () => {
    const table = await tableWithQr("R5", admin.cookie);
    const removed = await data<DiningTableView>(
      await del(`/api/v1/venue/tables/${table.id}`, admin.cookie),
    );
    heard.length = 0;

    const response = await replace(table.id, removed.version);
    expect(response.status).toBe(404);
    expect(await errorOf(response)).toMatchObject({ code: "not_found", message: "No such table" });
    expect(await codeOf(table.id)).toBe(table.qrCode);

    const none = await replace("01890000-0000-7000-8000-000000000000", 0);
    expect(none.status).toBe(404);
    expect(heard).toEqual([]);
  });

  it("refuses a body without a version", async () => {
    const table = await tableWithQr("R6", admin.cookie);
    const response = await post(`/api/v1/venue/tables/${table.id}/qr-code`, {}, admin.cookie);
    expect(response.status).toBe(422);
    expect(await codeOf(table.id)).toBe(table.qrCode);
  });

  it("writes venue.table-qr-replaced with the issue times and never a code", async () => {
    const table = await tableWithQr("R7", admin.cookie);
    const before = await entryOf(table.id);
    const entry = await data<TableQrCode>(await replace(table.id, table.version));
    const fresh = await codeOf(table.id);

    const [written, ...more] = await auditEntries("venue.table-qr-replaced", admin.id).then(
      (entries) => entries.filter((row) => row.entityId === table.id),
    );
    expect(more).toEqual([]);
    expect(written).toMatchObject({
      entityType: "table",
      entityId: table.id,
      before: { qrIssuedAt: before!.qrIssuedAt },
      after: { qrIssuedAt: entry.qrIssuedAt },
    });
    const text = JSON.stringify(written);
    expect(text).not.toContain(table.qrCode);
    expect(text).not.toContain(fresh);
  });

  it("signals venue.changed to the floor and the cashier", async () => {
    const table = await tableWithQr("R8", admin.cookie);
    heard.length = 0;
    expect((await replace(table.id, table.version)).status).toBe(200);
    const event = { type: "venue.changed", id: table.id };
    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", event],
        ["cashier", event],
      ]),
    );
    expect(heard).toHaveLength(2);
  });
});

describe("GET /api/v1/venue/tables/qr-codes", () => {
  it("answers each live table's link on the app's origin, ordered as the tables list", async () => {
    const terrace = await addSection("QR terrace", admin.cookie);
    for (const label of ["T10", "T2", "T1"]) await addTable(terrace.id, label, admin.cookie);
    const gone = await addTable(terrace.id, "T3", admin.cookie);
    expect((await del(`/api/v1/venue/tables/${gone.id}`, admin.cookie)).status).toBe(200);

    const response = await listCodes();
    expect(response.status).toBe(200);
    const entries = await data<TableQrCode[]>(response);
    for (const entry of entries) {
      expect(() => tableQrCodeSchema.strict().parse(entry)).not.toThrow();
      expect(entry.link).toBe(`${ORIGIN}/t/${await codeOf(entry.id)}`);
      expect(new URL(entry.link).origin).toBe(ORIGIN);
    }

    const tables = await data<DiningTableView[]>(await get("/api/v1/venue/tables", admin.cookie));
    expect(entries.map((entry) => entry.id)).toEqual(tables.map((table) => table.id));
    expect(entries.map((entry) => entry.id)).not.toContain(gone.id);
    expect(
      entries.filter((entry) => entry.section.id === terrace.id).map((entry) => entry.label),
    ).toEqual(["T1", "T2", "T10"]);
    expect(entries.find((entry) => entry.label === "T1")?.section).toEqual({
      id: terrace.id,
      name: "QR terrace",
    });
  });

  it("is read only with venue.table.manage; the staff table view has no code", async () => {
    for (const role of ["waiter", "cashier", "front_desk", "bartender", "kitchen"]) {
      const account = await createStaff(role, `qr-role-${role}@example.et`);
      const { cookie } = await signIn(account.email);
      expect((await listCodes(cookie)).status).toBe(403);
    }

    const roleResponse = await post(
      "/api/v1/roles",
      { name: "QR printer", permissions: [{ permission: "venue.table.manage" }] },
      admin.cookie,
    );
    expect(roleResponse.status).toBe(201);
    const role = await data<RoleView>(roleResponse);
    const printer = await signedInStaff(role.key, "qr-printer@example.et");
    expect((await listCodes(printer.cookie)).status).toBe(200);

    const tables = await data<DiningTableView[]>(await get("/api/v1/venue/tables", admin.cookie));
    for (const table of tables) {
      expect(Object.keys(table)).not.toContain("qrCode");
      expect(JSON.stringify(table)).not.toContain(await codeOf(table.id));
    }
  });

  it("Code not from the label: labels one character apart share nothing in their codes", async () => {
    const section = await addSection("QR twins", admin.cookie);
    const a = await addTable(section.id, "Terrace-1", admin.cookie);
    const b = await addTable(section.id, "Terrace-2", admin.cookie);
    const [first, second] = [await entryOf(a.id), await entryOf(b.id)];
    const [codeA, codeB] = [await codeOf(a.id), await codeOf(b.id)];

    for (const code of [codeA, codeB]) {
      // 16 random bytes in base64url, with no trace of the label. The labels are
      // long, since random codes contain a short one like "W1" now and then.
      expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(Buffer.from(code, "base64url")).toHaveLength(16);
      expect(code.toLowerCase()).not.toContain("terrace-1");
      expect(code.toLowerCase()).not.toContain("terrace-2");
    }
    expect(codeA).not.toBe(codeB);
    expect(first!.link).not.toBe(second!.link);
    // A replaced code is fresh too, not the old one changed.
    const replaced = await data<TableQrCode>(await replace(a.id, a.version));
    expect(replaced.link).not.toBe(first!.link);
    expect(replaced.link).not.toBe(second!.link);
    expect(await codeOf(a.id)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
