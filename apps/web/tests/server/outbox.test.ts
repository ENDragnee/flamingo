import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/[[...route]]/route";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { guestCall, tableWithQr } from "./calls-helpers";
import { ORIGIN, signedInStaff } from "./helpers";

/**
 * The realtime outbox: a write's signals are saved in its own transaction,
 * sent once it commits and marked sent, and the `outbox` job sends again
 * what was left unsent. Against a real database and the memory realtime.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "outbox-admin@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["floor"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});
afterEach(() => {
  vi.restoreAllMocks();
});

const runJob = (authorization = `Bearer ${process.env.CRON_SECRET}`) =>
  GET(new Request(`${ORIGIN}/api/cron/outbox`, { headers: { authorization } }));
const jobResult = async (response: Response) =>
  ((await response.json()) as { data: Record<string, number> }).data;

/** The outbox messages that hold a signal about `id`. */
async function messagesAbout(id: string) {
  return db.$queryRaw<{ id: string; signals: unknown; sentAt: Date | null; attempts: number }[]>`
    SELECT "id", "signals", "sentAt", "attempts" FROM "OutboxMessage"
    WHERE "signals" @> ${JSON.stringify([{ event: { id } }])}::jsonb`;
}
const callOn = async (tableId: string) =>
  db.tableCall.findFirstOrThrow({ where: { tableId }, select: { id: true } });
const callChanged = (id: string): [RealtimeTopic, RealtimeEvent] => [
  "floor",
  { type: "call.changed", id },
];

describe("the realtime outbox", () => {
  it("saves a write's signals with it, sends them once it commits, and marks them sent", async () => {
    const table = await tableWithQr("O1", admin.cookie);
    heard.length = 0;
    expect((await guestCall(table.qrCode, "198.51.100.71")).status).toBe(200);
    const call = await callOn(table.id);

    expect(heard).toEqual([callChanged(call.id)]);
    await vi.waitFor(async () => {
      const [message] = await messagesAbout(call.id);
      expect(message).toMatchObject({
        signals: [{ topic: "floor", event: { type: "call.changed", id: call.id } }],
      });
      expect(message!.sentAt).not.toBeNull();
    });
  });

  it("saves nothing for a write that rolled back", async () => {
    const table = await tableWithQr("O2", admin.cookie);
    expect((await guestCall(table.qrCode, "198.51.100.72")).status).toBe(200);
    const call = await callOn(table.id);
    const before = await db.outboxMessage.count();
    heard.length = 0;

    // The table already has an open call: the insert fails and rolls back.
    expect((await guestCall(table.qrCode, "198.51.100.72")).status).toBe(200);
    expect(await db.outboxMessage.count()).toBe(before);
    expect(heard).toEqual([]);
    expect(await messagesAbout(call.id)).toHaveLength(1);
  });

  it("leaves a message whose publish failed for the job, which sends it after the grace period", async () => {
    const table = await tableWithQr("O3", admin.cookie);
    const now = new Date();
    vi.spyOn(clock, "now").mockReturnValue(now);
    const publish = vi
      .spyOn(realtime.memory!, "publish")
      .mockRejectedValueOnce(new Error("Ably is down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    heard.length = 0;

    expect((await guestCall(table.qrCode, "198.51.100.73")).status).toBe(200);
    const call = await callOn(table.id);
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(heard).toEqual([]);
    const [unsent] = await messagesAbout(call.id);
    expect(unsent!.sentAt).toBeNull();

    // Within the grace period the job leaves it: the request may still be sending.
    vi.spyOn(clock, "now").mockReturnValue(new Date(now.getTime() + 10_000));
    expect((await runJob()).status).toBe(200);
    expect(heard).toEqual([]);

    vi.spyOn(clock, "now").mockReturnValue(new Date(now.getTime() + 31_000));
    const response = await runJob();
    expect(response.status).toBe(200);
    expect(await jobResult(response)).toMatchObject({ failed: 0 });
    expect(heard).toEqual([callChanged(call.id)]);
    const [sent] = await messagesAbout(call.id);
    expect(sent).toMatchObject({ attempts: 1 });
    expect(sent!.sentAt).not.toBeNull();

    // Sent: a later run sends nothing again.
    heard.length = 0;
    vi.spyOn(clock, "now").mockReturnValue(new Date(now.getTime() + 120_000));
    await runJob();
    expect(heard).toEqual([]);
  });

  it("gives up on a message unsent for an hour, and deletes sent ones after a day", async () => {
    const now = new Date();
    const old = { signals: [], createdAt: new Date(now.getTime() - 61 * 60_000) };
    const lost = await db.outboxMessage.create({ data: { id: crypto.randomUUID(), ...old } });
    const sentLongAgo = await db.outboxMessage.create({
      data: {
        id: crypto.randomUUID(),
        signals: [],
        createdAt: new Date(now.getTime() - 25 * 60 * 60_000),
        sentAt: new Date(now.getTime() - 25 * 60 * 60_000),
      },
    });
    const sentToday = await db.outboxMessage.create({
      data: { id: crypto.randomUUID(), signals: [], createdAt: now, sentAt: now },
    });
    vi.spyOn(clock, "now").mockReturnValue(now);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await jobResult(await runJob());
    expect(result.abandoned).toBeGreaterThanOrEqual(1);
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    const left = async (id: string) => (await db.outboxMessage.count({ where: { id } })) === 1;
    expect(await left(lost.id)).toBe(false);
    expect(await left(sentLongAgo.id)).toBe(false);
    expect(await left(sentToday.id)).toBe(true);
  });

  it("answers 401 without the cron secret", async () => {
    expect((await runJob("Bearer wrong")).status).toBe(401);
  });
});
