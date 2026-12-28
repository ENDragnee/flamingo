import type { NotificationView, RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { guestCall, openCallOf, openCalls, tableWithQr } from "./calls-helpers";
import { get, signedInStaff } from "./helpers";
import { data, del, errorOf } from "./venue-helpers";

/**
 * A guest calls a waiter (FEATURE-0307 tasks 7.2 and 7.3; customer-calls
 * spec; EPIC-03/D7, DEC-0035) through the mounted `/api` route, against a
 * real database and the memory realtime.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "calls-boss@example.et");
const abebe = await signedInStaff("waiter", "calls-abebe@example.et");
const bethel = await signedInStaff("waiter", "calls-bethel@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor", `user:${abebe.id}`, `user:${bethel.id}`], (topic, event) =>
  heard.push([topic, event]),
);
/** What was heard, without the `venue.changed` of setting up tables. */
const signals = () => heard.filter(([, event]) => event.type !== "venue.changed");
beforeEach(() => {
  heard.length = 0;
});

const inbox = async (cookie: string) =>
  data<NotificationView[]>(await get("/api/v1/notifications", cookie));

describe("POST /api/public/tables/{qrCode}/call", () => {
  it("makes an open call for the table, signed out", async () => {
    const table = await tableWithQr("G1", admin.cookie);
    const response = await guestCall(table.qrCode, "198.51.100.1");
    expect(response.status).toBe(200);
    expect(await data(response)).toEqual({ message: "A waiter is on the way" });
    expect(await db.tableCall.count({ where: { tableId: table.id, status: "open" } })).toBe(1);
  });

  it("Table already calling: no new call, and the guest is told a waiter is on the way", async () => {
    const table = await tableWithQr("G7", admin.cookie, abebe.id);
    expect((await guestCall(table.qrCode, "198.51.100.2")).status).toBe(200);
    heard.length = 0;

    const again = await guestCall(table.qrCode, "198.51.100.3");
    expect(again.status).toBe(200);
    expect(await data(again)).toEqual({ message: "A waiter is on the way" });
    expect(await db.tableCall.count({ where: { tableId: table.id } })).toBe(1);
    // The waiter was told once, and the repeat sent nothing.
    expect(await db.notification.count({ where: { recipientId: abebe.id } })).toBe(1);
    expect(signals()).toEqual([]);
  });

  it("answers 404 for an unknown code and for a removed table", async () => {
    const unknown = await guestCall("not-a-real-code", "198.51.100.4");
    expect(unknown.status).toBe(404);
    expect(await errorOf(unknown)).toEqual({ code: "not_found", message: "No such table" });

    const table = await tableWithQr("G2", admin.cookie);
    expect((await del(`/api/v1/venue/tables/${table.id}`, admin.cookie)).status).toBe(200);
    expect((await guestCall(table.qrCode, "198.51.100.4")).status).toBe(404);
  });

  it("limits each address to 10 calls a minute", async () => {
    const table = await tableWithQr("G3", admin.cookie);
    for (let n = 0; n < 10; n += 1) {
      expect((await guestCall(table.qrCode, "203.0.113.50")).status).toBe(200);
    }
    const refused = await guestCall(table.qrCode, "203.0.113.50");
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).code).toBe("rate_limited");
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another address still gets through.
    expect((await guestCall(table.qrCode, "203.0.113.51")).status).toBe(200);
  });

  it("replays the first answer for a repeated Idempotency-Key", async () => {
    const table = await tableWithQr("G4", admin.cookie);
    const first = await guestCall(table.qrCode, "198.51.100.5", "guest-call-1");
    const again = await guestCall(table.qrCode, "198.51.100.5", "guest-call-1");
    expect(again.status).toBe(first.status);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await db.tableCall.count({ where: { tableId: table.id } })).toBe(1);
  });
});

describe("Call routing", () => {
  it("Unassigned table: every signed-in waiter sees the call", async () => {
    const table = await tableWithQr("U9", admin.cookie);
    expect((await guestCall(table.qrCode, "198.51.100.6")).status).toBe(200);
    const call = await openCallOf(table.id);

    for (const waiter of [abebe, bethel]) {
      const calls = await openCalls(waiter.cookie);
      expect(calls.find(({ id }) => id === call.id)).toMatchObject({
        table: { id: table.id, label: "U9", sectionName: "Section of U9" },
        status: "open",
        waiter: null,
      });
    }
    // No one in particular is told: the call reaches them through the floor.
    expect(signals()).toEqual([["floor", { type: "call.changed", id: call.id }]]);
    expect(await db.notification.count({ where: { entityId: call.id } })).toBe(0);
  });

  it("Assigned table: the waiter is notified, and the call is in everyone's list", async () => {
    const table = await tableWithQr("A5", admin.cookie, bethel.id);
    expect((await guestCall(table.qrCode, "198.51.100.7")).status).toBe(200);
    const call = await openCallOf(table.id);

    const [notice] = await inbox(bethel.cookie);
    expect(notice).toMatchObject({
      kind: "table_call",
      title: "Table A5 is calling",
      href: "/floor",
    });
    // Abebe has the G7 call from above, but not this one.
    expect((await inbox(abebe.cookie)).map(({ title }) => title)).not.toContain(
      "Table A5 is calling",
    );
    const listed = (await openCalls(abebe.cookie)).find(({ id }) => id === call.id);
    expect(listed).toBeDefined();

    expect(signals()).toEqual(
      expect.arrayContaining([
        ["floor", { type: "call.changed", id: call.id }],
        // The waiter's own topic carries the call and the notification.
        [`user:${bethel.id}`, { type: "call.changed", id: call.id, call: listed }],
        [
          `user:${bethel.id}`,
          { type: "notification.changed", id: notice!.id, notification: notice },
        ],
      ]),
    );
    expect(signals()).toHaveLength(3);
  });

  it("keeps the calls list from staff without service.call.attend", async () => {
    const cashier = await signedInStaff("cashier", "calls-cashier@example.et");
    expect((await get("/api/v1/calls", cashier.cookie)).status).toBe(403);
  });
});
