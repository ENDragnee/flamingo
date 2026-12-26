import type { NotificationView, RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { notifier, type NewNotification } from "@waldo/core/staff";
import { withTx } from "@waldo/db";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { contextFor } from "@/server/context";
import { db } from "@/server/db";
import { realtime } from "@/server/realtime";
import { get, post, signedInStaff } from "./helpers";
import { data, errorOf } from "./venue-helpers";

/**
 * The notification inbox routes (FEATURE-0307 task 7.1; table-service spec,
 * "Waiter notifications"; EPIC-03/D7). The orders lane writes the rejected
 * and ready notifications through `notifier`; here the test writes them the
 * same way and reads them through the mounted `/api` route.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const waiter = await signedInStaff("waiter", "inbox-waiter@example.et");
const other = await signedInStaff("waiter", "inbox-other@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe([`user:${waiter.id}`, `user:${other.id}`], (topic, event) =>
  heard.push([topic, event]),
);
beforeEach(() => {
  heard.length = 0;
});

/** Writes one notification as another use case would, in its own transaction. */
async function notify(input: NewNotification): Promise<NotificationView> {
  const ctx = contextFor(await guard.requirePrincipal(waiter.headers));
  const notices = notifier(ctx);
  const view = await withTx(ctx.db, (tx) => notices.notify(tx, input));
  await notices.cleared();
  return view;
}

const inbox = async (cookie: string) =>
  data<NotificationView[]>(await get("/api/v1/notifications", cookie));
const dismiss = (id: string, cookie: string) =>
  post(`/api/v1/notifications/${id}/dismiss`, {}, cookie);

describe("GET /api/v1/notifications", () => {
  it('Ticket ready: the bill\'s owner sees "Table 5: K-104 is ready for pickup"', async () => {
    const written = await notify({
      recipientId: waiter.id,
      kind: "ticket_ready",
      title: "Table 5: K-104 is ready for pickup",
      href: "/floor/bills/01a2b27b-d1c1-76b7-afe7-1e3dbf637630",
      entityType: "ticket",
      entityId: "01a2b27b-d1c1-76b7-afe7-1e3dbf637631",
    });
    expect(await inbox(waiter.cookie)).toEqual([written]);
    expect(written).toMatchObject({
      kind: "ticket_ready",
      title: "Table 5: K-104 is ready for pickup",
      href: "/floor/bills/01a2b27b-d1c1-76b7-afe7-1e3dbf637630",
    });
    expect(await inbox(other.cookie)).toEqual([]);
  });

  it("lists newest first, and a notification stays until it is dismissed", async () => {
    const rejected = await notify({
      recipientId: waiter.id,
      kind: "round_rejected",
      title: "Table 2: round sent back",
      body: "Item unavailable",
    });
    // Reading does not dismiss it.
    for (let read = 0; read < 3; read += 1) {
      expect((await inbox(waiter.cookie))[0]).toEqual(rejected);
    }

    const response = await dismiss(rejected.id, waiter.cookie);
    expect(response.status).toBe(200);
    expect(await data(response)).toEqual(rejected);
    expect((await inbox(waiter.cookie)).map(({ id }) => id)).not.toContain(rejected.id);
    expect(heard).toEqual(
      expect.arrayContaining([
        [`user:${waiter.id}`, { type: "notification.changed", id: rejected.id, dismissed: true }],
      ]),
    );
  });

  it("refuses someone else's notification as not found, and a second dismiss as handled", async () => {
    const mine = await notify({
      recipientId: waiter.id,
      kind: "table_call",
      title: "Table 9 is calling",
    });
    const theirs = await dismiss(mine.id, other.cookie);
    expect(theirs.status).toBe(404);
    expect((await errorOf(theirs)).code).toBe("not_found");

    expect((await dismiss(mine.id, waiter.cookie)).status).toBe(200);
    const again = await dismiss(mine.id, waiter.cookie);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("record_changed");
  });

  it("needs sign-in", async () => {
    expect((await get("/api/v1/notifications", "")).status).toBe(401);
  });
});
