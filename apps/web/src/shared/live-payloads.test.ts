import { QueryClient } from "@tanstack/react-query";
import { listNotificationsQueryKey } from "@waldo/api-client";
import type { NotificationView } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { applyLivePayload, applyNotificationSignal, inboxAfterRead } from "./live-payloads";

const note = (id: string, createdAt: string): NotificationView => ({
  id,
  kind: "ticket_ready",
  title: `${id} is ready`,
  body: null,
  href: "/floor/bills/b1",
  createdAt,
});
const a = note("00000000-0000-7000-8000-00000000000a", "2026-12-26T18:00:00.000Z");
const b = note("00000000-0000-7000-8000-00000000000b", "2026-12-26T18:05:00.000Z");
const written = (notification: NotificationView) =>
  ({ type: "notification.changed", id: notification.id, notification }) as const;
const dismissed = (id: string) => ({ type: "notification.changed", id, dismissed: true }) as const;

describe("applyNotificationSignal", () => {
  it("adds a new notification newest first, once however often it arrives", () => {
    const seen = new Set<string>();
    const once = applyNotificationSignal([a], written(b), seen);
    expect(once).toEqual([b, a]);
    expect(applyNotificationSignal(once, written(b), seen)).toEqual([b, a]);
  });

  it("removes a dismissed one, and never adds it back from a late signal", () => {
    const seen = new Set<string>();
    const after = applyNotificationSignal([b, a], dismissed(b.id), seen);
    expect(after).toEqual([a]);
    expect(applyNotificationSignal(after, written(b), seen)).toEqual([a]);
    expect(applyNotificationSignal(after, dismissed(b.id), seen)).toEqual([a]);
  });
});

describe("applyLivePayload", () => {
  it("updates the cached inbox for a signal with data, and leaves plain signals to a refetch", () => {
    const client = new QueryClient();
    client.setQueryData(listNotificationsQueryKey(), { data: [a] });
    expect(applyLivePayload(client, written(b))).toBe(true);
    expect(client.getQueryData(listNotificationsQueryKey())).toEqual({ data: [b, a] });

    expect(applyLivePayload(client, { type: "notification.changed", id: a.id })).toBe(false);
    expect(applyLivePayload(client, { type: "call.changed", id: a.id })).toBe(false);
  });

  it("remembers a dismissal made before the inbox was loaded", () => {
    const client = new QueryClient();
    const c = note("00000000-0000-7000-8000-00000000000c", "2026-12-26T18:10:00.000Z");
    expect(applyLivePayload(client, dismissed(c.id))).toBe(true);
    client.setQueryData(listNotificationsQueryKey(), { data: [a] });
    applyLivePayload(client, written(c));
    expect(client.getQueryData(listNotificationsQueryKey())).toEqual({ data: [a] });
  });
});

describe("inboxAfterRead", () => {
  it("keeps what arrived during the read, and leaves out what was dismissed", () => {
    const client = new QueryClient();
    const d = note("00000000-0000-7000-8000-00000000000d", "2026-12-26T18:11:00.000Z");
    const e = note("00000000-0000-7000-8000-00000000000e", "2026-12-26T18:12:00.000Z");
    const askedAt = Date.now();
    applyLivePayload(client, written(e));
    applyLivePayload(client, dismissed(d.id));
    expect(inboxAfterRead(client, { data: [d, a] }, askedAt)).toEqual({ data: [e, a] });
  });

  it("believes the server once its cached answer must have ended", () => {
    const client = new QueryClient();
    const f = note("00000000-0000-7000-8000-00000000000f", "2026-12-26T18:13:00.000Z");
    applyLivePayload(client, written(f));
    const soon = Date.now() + 30_000;
    expect(inboxAfterRead(client, { data: [a] }, soon)).toEqual({ data: [f, a] });
    expect(inboxAfterRead(client, { data: [a] }, soon + 60_000)).toEqual({ data: [a] });
  });
});
