import type { NotificationView, TableCallView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import type { ApiDeps } from "../../../deps";
import { createMemoryIdempotencyStore, REPLAYED_HEADER } from "../../../middleware/idempotency";
import { actor, guardFor, signedInAs } from "../../../testing";

/**
 * The calls routes (FEATURE-0307): the inbox, the calls list and attend for
 * staff, and the public guest call with its per-IP limit and its
 * `Idempotency-Key`. The use cases are fakes; their rules have server tests.
 */

const CALL_ID = "01a2b27b-d1c1-76b7-afe7-1e3dbf637620";
const call: TableCallView = {
  id: CALL_ID,
  table: { id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637621", label: "T7", sectionName: "Lounge" },
  status: "open",
  waiter: null,
  createdAt: "2026-12-26T08:00:00.000Z",
  attendedAt: null,
  attendedBy: null,
};
const notice: NotificationView = {
  id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637622",
  kind: "table_call",
  title: "Table T7 is calling",
  body: null,
  href: "/floor",
  createdAt: "2026-12-26T08:00:00.000Z",
};

const guestCalls: string[] = [];
const hits: { bucket: string; subject: string }[] = [];
let allowed = true;

const deps: ApiDeps = {
  clock: fixedClock("2026-12-26T08:00:00Z"),
  guard: guardFor(
    actor("w1", "waiter", [{ permission: "service.call.attend" }]),
    actor("c1", "cashier", []),
  ),
  idempotency: createMemoryIdempotencyStore(),
  modules: {
    notifications: {
      list: async () => [notice],
      dismiss: async (_by, id) =>
        id === notice.id ? ok(notice) : err({ code: "not_found", message: "No such notification" }),
    },
    calls: {
      list: async () => [call],
      attend: async (by) =>
        ok({ ...call, status: "attended", attendedBy: { id: by.id, name: "W" } }),
      guestCall: async (qrCode) => {
        guestCalls.push(qrCode);
        return qrCode === "known"
          ? ok({ message: "A waiter is on the way" })
          : err({ code: "not_found", message: "No such table" });
      },
    },
  },
  rateLimit: async (bucket, subject) => {
    hits.push({ bucket, subject });
    return { allowed, resetAfterMs: 1_500 };
  },
};
const { app } = createApp(deps);

const guestCall = (qrCode: string, headers: Record<string, string> = {}) =>
  app.request(`/api/public/tables/${qrCode}/call`, { method: "POST", headers });

describe("POST /api/public/tables/{qrCode}/call", () => {
  it("needs no sign-in and answers that a waiter is on the way", async () => {
    const response = await guestCall("known", { "x-forwarded-for": "198.51.100.7, 10.0.0.1" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { message: "A waiter is on the way" } });
    expect(hits.at(-1)).toEqual({ bucket: "guest-call", subject: "198.51.100.7" });
  });

  it("answers 404 for an unknown code", async () => {
    const response = await guestCall("unknown");
    expect(response.status).toBe(404);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("not_found");
  });

  it("refuses an address over its budget with 429 and Retry-After, without calling", async () => {
    allowed = false;
    const before = guestCalls.length;
    const response = await guestCall("known", { "x-real-ip": "203.0.113.9" });
    allowed = true;
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("2");
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      "rate_limited",
    );
    expect(guestCalls).toHaveLength(before);
    expect(hits.at(-1)).toEqual({ bucket: "guest-call", subject: "203.0.113.9" });
  });

  it("replays the first answer for a repeated Idempotency-Key from the same address", async () => {
    const headers = { "x-forwarded-for": "192.0.2.4", "idempotency-key": "guest-1" };
    const before = guestCalls.length;
    const first = await guestCall("known", headers);
    const again = await guestCall("known", headers);
    expect(again.status).toBe(first.status);
    expect(again.headers.get(REPLAYED_HEADER)).toBe("true");
    expect(guestCalls).toHaveLength(before + 1);
  });

  it("is not part of the staff API", async () => {
    const response = await app.request("/api/v1/public/tables/known/call", { method: "POST" });
    expect(response.status).toBe(404);
  });
});

describe("calls and notifications for staff", () => {
  it("lists open calls for a waiter and refuses a cashier", async () => {
    const waiter = await app.request("/api/v1/calls", { headers: signedInAs("w1") });
    expect(waiter.status).toBe(200);
    expect(await waiter.json()).toEqual({ data: [call] });
    const cashier = await app.request("/api/v1/calls", { headers: signedInAs("c1") });
    expect(cashier.status).toBe(403);
  });

  it("attends a call, and a repeated key replays the answer", async () => {
    const headers = { ...signedInAs("w1"), "idempotency-key": "attend-1" };
    const path = `/api/v1/calls/${CALL_ID}/attend`;
    const first = await app.request(path, { method: "POST", headers });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { data: TableCallView }).data.status).toBe("attended");
    const again = await app.request(path, { method: "POST", headers });
    expect(again.headers.get(REPLAYED_HEADER)).toBe("true");
  });

  it("serves any signed-in caller's inbox and needs sign-in", async () => {
    const mine = await app.request("/api/v1/notifications", { headers: signedInAs("c1") });
    expect(mine.status).toBe(200);
    expect(await mine.json()).toEqual({ data: [notice] });
    expect((await app.request("/api/v1/notifications")).status).toBe(401);
    const dismissed = await app.request(`/api/v1/notifications/${notice.id}/dismiss`, {
      method: "POST",
      headers: signedInAs("c1"),
    });
    expect(dismissed.status).toBe(200);
  });
});
