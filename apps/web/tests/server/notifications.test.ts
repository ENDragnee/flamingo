import { NOTIFICATION_KINDS, type RealtimeEvent, type RealtimeTopic } from "@waldo/contracts";
import { dismissNotification, listNotifications, notifier } from "@waldo/core/staff";
import { NotificationKind, withTx } from "@waldo/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { clock } from "@/server/clock";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { signedInStaff } from "./helpers";

/**
 * The notification service the table service builds on (FEATURE-0301,
 * EPIC-03/D7) and `ctx.clock`, against a real database and the memory
 * realtime. The inbox routes and the call notifications are FEATURE-0307's.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const waiter = await signedInStaff("waiter", "notify-waiter@example.et");
const other = await signedInStaff("waiter", "notify-other@example.et");
const ctxOf = async (headers: Headers) => contextFor(await guard.requirePrincipal(headers));

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe([`user:${waiter.id}`, `user:${other.id}`], (topic, event) =>
  heard.push([topic, event]),
);
beforeEach(() => {
  heard.length = 0;
  vi.restoreAllMocks();
});

const ready = (recipientId: string, ticketId = "K-104") => ({
  recipientId,
  kind: "ticket_ready" as const,
  title: `${ticketId} is ready`,
  href: "/floor/bills/b1",
  entityType: "ticket",
  entityId: ticketId,
});

describe("notifier", () => {
  it("writes inside the caller's transaction and signals the recipient after it commits", async () => {
    const ctx = await ctxOf(waiter.headers);
    const notices = notifier(ctx);
    const written = await withTx(ctx.db, async (tx) => {
      const view = await notices.notify(tx, ready(waiter.id));
      expect(heard).toEqual([]);
      return view;
    });
    notices.signal();

    expect(written).toMatchObject({ kind: "ticket_ready", title: "K-104 is ready", body: null });
    expect(heard).toEqual([
      [`user:${waiter.id}`, { type: "notification.changed", id: written.id }],
    ]);
    notices.signal();
    expect(heard).toHaveLength(1);
  });

  it("leaves nothing and sends nothing when the transaction rolls back", async () => {
    const ctx = await ctxOf(waiter.headers);
    const notices = notifier(ctx);
    const before = await db.notification.count();
    await expect(
      withTx(ctx.db, async (tx) => {
        await notices.notify(tx, ready(waiter.id));
        throw new Error("approval failed");
      }),
    ).rejects.toThrow("approval failed");
    expect(await db.notification.count()).toBe(before);
    expect(heard).toEqual([]);
  });

  it("dismisses every open match for its recipients, and signals each", async () => {
    const ctx = await ctxOf(waiter.headers);
    const write = notifier(ctx);
    await withTx(ctx.db, async (tx) => {
      await write.notify(tx, { ...ready(waiter.id, "call-1"), kind: "table_call" });
      await write.notify(tx, { ...ready(other.id, "call-1"), kind: "table_call" });
    });
    heard.length = 0;

    const close = notifier(ctx);
    const count = await withTx(ctx.db, (tx) =>
      close.dismiss(tx, { kind: "table_call", entityType: "ticket", entityId: "call-1" }),
    );
    close.signal();
    expect(count).toBe(2);
    expect(heard.map(([topic]) => topic).sort()).toEqual(
      [`user:${waiter.id}`, `user:${other.id}`].sort(),
    );
  });

  it("stamps rows with ctx.clock", async () => {
    const at = new Date("2026-12-26T20:15:00.000Z");
    vi.spyOn(clock, "now").mockReturnValue(at);
    const ctx = await ctxOf(waiter.headers);
    const notices = notifier(ctx);
    const view = await withTx(ctx.db, (tx) => notices.notify(tx, ready(waiter.id, "K-1")));
    expect(view.createdAt).toBe(at.toISOString());
    expect(ctx.clock.now()).toEqual(at);
  });

  it("has the schema's kinds", () => {
    expect([...NOTIFICATION_KINDS].sort()).toEqual(Object.values(NotificationKind).sort());
  });
});

describe("the inbox", () => {
  it("lists one's own notifications, newest first, until they are dismissed", async () => {
    const ctx = await ctxOf(other.headers);
    const notices = notifier(ctx);
    vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-27T08:00:00Z"));
    const older = await withTx(ctx.db, (tx) => notices.notify(tx, ready(other.id, "B-1")));
    vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-27T08:05:00Z"));
    const newer = await withTx(ctx.db, (tx) => notices.notify(tx, ready(other.id, "B-2")));
    vi.restoreAllMocks();

    const listed = await listNotifications(ctx);
    expect(listed.slice(0, 2).map(({ id }) => id)).toEqual([newer.id, older.id]);
    expect(
      (await listNotifications(await ctxOf(waiter.headers))).map(({ id }) => id),
    ).not.toContain(newer.id);

    heard.length = 0;
    expect(await dismissNotification(ctx, older.id)).toMatchObject({ ok: true });
    expect(heard).toEqual([[`user:${other.id}`, { type: "notification.changed", id: older.id }]]);
    expect((await listNotifications(ctx)).map(({ id }) => id)).not.toContain(older.id);
    // It stays in the table, dismissed, for the daily cleanup.
    expect(await db.notification.findUnique({ where: { id: older.id } })).toMatchObject({
      dismissedAt: expect.any(Date),
    });
  });

  it("answers record_changed for a second dismiss and not_found for someone else's", async () => {
    const ctx = await ctxOf(waiter.headers);
    const notices = notifier(ctx);
    const mine = await withTx(ctx.db, (tx) => notices.notify(tx, ready(waiter.id, "K-7")));
    await dismissNotification(ctx, mine.id);
    expect(await dismissNotification(ctx, mine.id)).toMatchObject({
      ok: false,
      error: { code: "record_changed" },
    });
    const theirs = await withTx(ctx.db, (tx) => notices.notify(tx, ready(other.id, "K-8")));
    expect(await dismissNotification(ctx, theirs.id)).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
    expect(await dismissNotification(ctx, "not-a-uuid")).toMatchObject({
      error: { code: "not_found" },
    });
  });
});
