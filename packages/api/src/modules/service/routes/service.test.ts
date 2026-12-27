import type { BillView, BusinessDayView } from "@waldo/contracts";
import { err, fixedClock, ok } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../../../app";
import { createMemoryIdempotencyStore } from "../../../middleware/idempotency";
import type { ApiModules } from "../../../deps";
import { actor, guardFor, signedInAs } from "../../../testing";

const TABLE_ID = "01a2b27b-d1c1-76b7-afe7-1e3dbf637611";
const bill: BillView = {
  id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637620",
  number: 1,
  kind: "table",
  status: "open",
  table: { id: TABLE_ID, label: "L1" },
  tabName: null,
  owner: { id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637630", name: "abebe" },
  openedAt: "2026-12-26T08:00:00.000Z",
  total: 0,
  pendingTotal: 0,
  rounds: [],
  version: 0,
};
const day: BusinessDayView = {
  id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637640",
  number: 1,
  businessDate: "2026-12-26",
  status: "open",
  openingFloat: 0,
  openedAt: "2026-12-26T08:00:00.000Z",
  openedBy: { id: "01a2b27b-d1c1-76b7-afe7-1e3dbf637650", name: "cashier" },
};

let sends = 0;
const service = {
  currentDay: async () => null,
  openDay: async () => ok(day),
  openBill: async (_by, input) =>
    input.tableId === TABLE_ID
      ? ok({ bill, created: false })
      : ok({ bill: { ...bill, id: input.tableId }, created: true }),
  openTab: async (_by, input) => ok({ ...bill, kind: "tab", table: null, tabName: input.tabName }),
  moveTab: async () => err({ code: "conflict", message: "That table already has a bill" }),
  getBill: async () => ok(bill),
  sendRound: async () => {
    sends += 1;
    return ok(bill);
  },
} satisfies Partial<NonNullable<ApiModules["service"]>> as unknown as NonNullable<
  ApiModules["service"]
>;

const guard = guardFor(
  actor("w1", "waiter", [{ permission: "service.bill.open" }]),
  actor("c1", "cashier", [{ permission: "settings.day.open" }]),
  actor("w2", "waiter", [{ permission: "service.round.send" }]),
);
const idempotency = createMemoryIdempotencyStore();
const { app } = createApp({
  clock: fixedClock("2026-12-26T08:00:00Z"),
  guard,
  modules: { service },
  idempotency,
});

const send = (method: string, path: string, id: string, body?: unknown, key?: string) =>
  app.request(path, {
    method,
    headers: {
      ...signedInAs(id),
      "content-type": "application/json",
      ...(key !== undefined && { "idempotency-key": key }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("service routes: day and bills", () => {
  it("answers 200 for a table's existing bill and 201 for a new one", async () => {
    expect((await send("POST", "/api/v1/bills", "w1", { tableId: TABLE_ID })).status).toBe(200);
    const created = await send("POST", "/api/v1/bills", "w1", {
      tableId: "01a2b27b-d1c1-76b7-afe7-1e3dbf637699",
    });
    expect(created.status).toBe(201);
  });

  it("checks the permission before the body", async () => {
    expect((await send("POST", "/api/v1/bills", "c1", { tableId: TABLE_ID })).status).toBe(403);
    expect((await send("POST", "/api/v1/day", "w1", { openingFloat: 0 })).status).toBe(403);
    expect((await send("POST", "/api/v1/tabs", "w1", { tabName: "Yonas" })).status).toBe(403);
  });

  it("opens the day and reads it", async () => {
    expect((await send("POST", "/api/v1/day", "c1", { openingFloat: 0 })).status).toBe(201);
    expect(await (await send("GET", "/api/v1/day", "w1")).json()).toEqual({ data: null });
  });

  it("validates the body", async () => {
    expect((await send("POST", "/api/v1/bills", "w1", { tableId: "nope" })).status).toBe(422);
    expect((await send("POST", "/api/v1/day", "c1", { openingFloat: 1.5 })).status).toBe(422);
  });
});

describe("service routes: rounds", () => {
  it("replays a repeated send with the same Idempotency-Key without running it again", async () => {
    const path = `/api/v1/rounds/${bill.id}/send`;
    const first = await send("POST", path, "w2", undefined, "send-1");
    expect(first.status).toBe(200);
    const again = await send("POST", path, "w2", undefined, "send-1");
    expect(again.status).toBe(200);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await again.json()).toEqual(await first.json());
    expect(sends).toBe(1);
    expect((await send("POST", path, "w1", undefined, "send-2")).status).toBe(403);
  });
});
