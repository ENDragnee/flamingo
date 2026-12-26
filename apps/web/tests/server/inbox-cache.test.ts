import type { NotificationView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { env } from "@/env";
import { audit } from "@/server/audit";
import { appCache } from "@/server/cache";
import { db } from "@/server/db";
import { attend, guestCall, openCallOf, tableWithQr } from "./calls-helpers";
import { get, post, signedInStaff } from "./helpers";
import { data } from "./venue-helpers";

/**
 * Each person's inbox, cached in Redis and read through by
 * `GET /api/v1/notifications` (ARCH-006 §4). The table edits here bypass the
 * use cases on purpose: with Redis on the route keeps serving the cached
 * inbox until a write clears it, and with Redis off it reads every change at
 * once.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const cached = env.REDIS_ENABLED;
const admin = await signedInStaff("admin", "inbox-cache-admin@example.et");
const waiter = await signedInStaff("waiter", "inbox-cache-waiter@example.et");

const inbox = async (cookie: string) =>
  (await data<NotificationView[]>(await get("/api/v1/notifications", cookie))).map(
    ({ title }) => title,
  );
/** A notification written behind the app's back, so no cache is cleared. */
const sneakIn = (title: string) =>
  db.notification.create({
    data: { recipientId: waiter.id, kind: "ticket_ready", title, createdAt: new Date() },
    select: { id: true },
  });

describe("the cached inbox", () => {
  it("is served until a write clears it", async () => {
    expect(await inbox(waiter.cookie)).toEqual([]);
    await sneakIn("written directly");
    expect(await inbox(waiter.cookie)).toEqual(cached ? [] : ["written directly"]);

    await appCache.invalidate({ kind: "inbox", userId: waiter.id });
    expect(await inbox(waiter.cookie)).toEqual(["written directly"]);
  });

  it("is cleared when a guest's call notifies the waiter, and when the call is attended", async () => {
    const before = await inbox(waiter.cookie);
    const table = await tableWithQr("IC1", admin.cookie, waiter.id);
    expect((await guestCall(table.qrCode, "198.51.100.81")).status).toBe(200);
    expect(await inbox(waiter.cookie)).toEqual(["Table IC1 is calling", ...before]);

    const call = await openCallOf(table.id);
    expect((await attend(call.id, waiter.cookie)).status).toBe(200);
    expect(await inbox(waiter.cookie)).toEqual(before);
  });

  it("is cleared when its owner dismisses a notification", async () => {
    const { id } = await sneakIn("to dismiss");
    await appCache.invalidate({ kind: "inbox", userId: waiter.id });
    expect(await inbox(waiter.cookie)).toContain("to dismiss");

    expect((await post(`/api/v1/notifications/${id}/dismiss`, {}, waiter.cookie)).status).toBe(200);
    expect(await inbox(waiter.cookie)).not.toContain("to dismiss");
  });
});
