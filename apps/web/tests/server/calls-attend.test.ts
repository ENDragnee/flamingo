import type {
  NotificationView,
  RealtimeEvent,
  RealtimeTopic,
  TableCallView,
} from "@waldo/contracts";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { attend, guestCall, openCallOf, openCalls, tableWithQr } from "./calls-helpers";
import { get, signedInStaff } from "./helpers";
import { data, errorOf } from "./venue-helpers";

/**
 * A waiter attends a call (FEATURE-0307 task 7.4; customer-calls spec,
 * "Attend a call"; EPIC-03/D7) through the mounted `/api` route, against a
 * real database and the memory realtime.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "attend-boss@example.et");
const abebe = await signedInStaff("waiter", "attend-abebe@example.et");
const bethel = await signedInStaff("waiter", "attend-bethel@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor", `user:${abebe.id}`, `user:${bethel.id}`], (topic, event) =>
  heard.push([topic, event]),
);
/** What was heard, without the `venue.changed` of setting up tables. */
const signals = () => heard.filter(([, event]) => event.type !== "venue.changed");
beforeEach(() => {
  heard.length = 0;
  vi.restoreAllMocks();
});

let address = 0;
/** A table of `waiterId`'s (or nobody's) with an open call on it. */
async function calledTable(label: string, waiterId: string | null = null) {
  const table = await tableWithQr(label, admin.cookie, waiterId);
  address += 1;
  expect((await guestCall(table.qrCode, `198.51.100.${address}`)).status).toBe(200);
  const call = await openCallOf(table.id);
  heard.length = 0;
  return { table, call };
}

const inbox = async (cookie: string) =>
  data<NotificationView[]>(await get("/api/v1/notifications", cookie));

describe("POST /api/v1/calls/{id}/attend", () => {
  it("Waiter attends: the call disappears for all waiters and the table is given to open", async () => {
    const { table, call } = await calledTable("T7", abebe.id);
    const [notice] = await inbox(abebe.cookie);
    expect(notice?.kind).toBe("table_call");
    vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-26T19:30:00Z"));

    const response = await attend(call.id, abebe.cookie);
    expect(response.status).toBe(200);
    const attended = await data<TableCallView>(response);
    expect(attended).toMatchObject({
      id: call.id,
      status: "attended",
      table: { id: table.id, label: "T7" },
      waiter: { id: abebe.id },
      attendedBy: { id: abebe.id },
      attendedAt: "2026-12-26T19:30:00.000Z",
    });

    for (const waiter of [abebe, bethel]) {
      expect((await openCalls(waiter.cookie)).map(({ id }) => id)).not.toContain(call.id);
    }
    // Its notification is dismissed with it.
    expect(await inbox(abebe.cookie)).toEqual([]);
    expect(signals()).toEqual(
      expect.arrayContaining([
        ["floor", { type: "call.changed", id: call.id }],
        // The waiter's own topic carries the call and the dismissal.
        [`user:${abebe.id}`, { type: "call.changed", id: call.id, call: attended }],
        [`user:${abebe.id}`, { type: "notification.changed", id: notice!.id, dismissed: true }],
      ]),
    );
    expect(signals()).toHaveLength(3);
  });

  it("any waiter may attend, even on another waiter's table", async () => {
    const { call } = await calledTable("T8", abebe.id);
    const response = await attend(call.id, bethel.cookie);
    expect(response.status).toBe(200);
    expect((await data<TableCallView>(response)).attendedBy).toMatchObject({ id: bethel.id });
    expect(await inbox(abebe.cookie)).toEqual([]);
  });

  it('a second waiter attending the same call sees "This record was already handled"', async () => {
    const { call } = await calledTable("T9");
    expect((await attend(call.id, abebe.cookie)).status).toBe(200);
    heard.length = 0;

    const late = await attend(call.id, bethel.cookie);
    expect(late.status).toBe(409);
    expect(await errorOf(late)).toEqual({
      code: "record_changed",
      message: "This record was already handled",
    });
    expect(signals()).toEqual([]);
  });

  it("of two waiters attending at once, exactly one wins", async () => {
    const { call } = await calledTable("T10");
    const answers = await Promise.all([
      attend(call.id, abebe.cookie),
      attend(call.id, bethel.cookie),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await db.tableCall.count({ where: { id: call.id, status: "attended" } })).toBe(1);
  });

  it("replays the first answer for a repeated Idempotency-Key", async () => {
    const { call } = await calledTable("T11");
    const first = await attend(call.id, abebe.cookie, "attend-key-1");
    const again = await attend(call.id, abebe.cookie, "attend-key-1");
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await data(again)).toEqual(await data(first));
  });

  it("answers 404 for an unknown call and 403 without service.call.attend", async () => {
    expect((await attend("01a2b27b-d1c1-76b7-afe7-1e3dbf637699", abebe.cookie)).status).toBe(404);
    expect((await attend("not-an-id", abebe.cookie)).status).toBe(404);
    const { call } = await calledTable("T12");
    const cashier = await signedInStaff("cashier", "attend-cashier@example.et");
    expect((await attend(call.id, cashier.cookie)).status).toBe(403);
    expect(await db.tableCall.count({ where: { id: call.id, status: "open" } })).toBe(1);
  });
});
