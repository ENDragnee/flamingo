import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dataEnvelope } from "@waldo/contracts";
import type { Clock } from "@waldo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { handleError } from "../app";
import { ApiProblem, validationHook } from "../errors";
import { actor, guardFor, signedInAs } from "../testing";
import {
  createMemoryIdempotencyStore,
  IDEMPOTENCY_HEADER,
  idempotencyHeaders,
  idempotent,
  REPLAYED_HEADER,
} from "./idempotency";
import { requirePermission } from "./principal";

/**
 * `idempotent()` on a test-only route (EPIC-03/D9, task 8.2's mechanism):
 * a "send" that counts how often it really ran.
 */
const waiter = actor("w1", "waiter", [{ permission: "service.round.send" }]);
const other = actor("w2", "waiter", [{ permission: "service.round.send" }]);
const guard = guardFor(waiter, other);

let now = new Date("2026-12-26T18:00:00Z");
const clock: Clock = { now: () => new Date(now) };
let store = createMemoryIdempotencyStore();
let runs = 0;
let outcome: "ok" | "refuse" | "crash" | "wait" = "ok";
let gate: Promise<void> = Promise.resolve();

beforeEach(() => {
  now = new Date("2026-12-26T18:00:00Z");
  store = createMemoryIdempotencyStore();
  runs = 0;
  outcome = "ok";
});

function testApp() {
  const app = new OpenAPIHono({ defaultHook: validationHook });
  const send = createRoute({
    method: "post",
    path: "/rounds/{id}/send",
    middleware: [
      requirePermission(guard, "service.round.send"),
      idempotent({
        get idempotency() {
          return store;
        },
        clock,
      }),
    ] as const,
    request: {
      params: z.object({ id: z.string() }),
      headers: idempotencyHeaders,
      body: {
        required: true,
        content: { "application/json": { schema: z.object({ quantity: z.int().positive() }) } },
      },
    },
    responses: {
      201: {
        description: "Sent",
        content: {
          "application/json": { schema: dataEnvelope(z.object({ run: z.int(), id: z.string() })) },
        },
      },
    },
  });
  app.openapi(send, async (c) => {
    runs += 1;
    if (outcome === "wait") await gate;
    if (outcome === "refuse")
      throw new ApiProblem("conflict", "Send or clear the current round first");
    if (outcome === "crash") throw new Error("database went away");
    return c.json({ data: { run: runs, id: c.req.valid("param").id } }, 201);
  });
  app.onError(handleError);
  return app;
}

const request = (
  options: { key?: string; as?: string; id?: string; body?: unknown } = {},
): Promise<Response> =>
  Promise.resolve(
    testApp().request(`/rounds/${options.id ?? "r1"}/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...signedInAs(options.as ?? "w1"),
        ...(options.key === undefined ? {} : { [IDEMPOTENCY_HEADER]: options.key }),
      },
      body: JSON.stringify(options.body ?? { quantity: 2 }),
    }),
  );

describe("idempotent()", () => {
  it("runs every request sent without a key", async () => {
    await request();
    await request();
    expect(runs).toBe(2);
    expect(store.size()).toBe(0);
  });

  it("replays the first answer for a repeated key and runs nothing new", async () => {
    const first = await request({ key: "k-1" });
    const again = await request({ key: "k-1" });

    expect(runs).toBe(1);
    expect(first.status).toBe(201);
    expect(first.headers.get(REPLAYED_HEADER)).toBeNull();
    expect(again.status).toBe(201);
    expect(again.headers.get(REPLAYED_HEADER)).toBe("true");
    expect(again.headers.get("content-type")).toMatch(/application\/json/);
    expect(await again.json()).toEqual(await first.json());
  });

  it("keeps each caller's keys apart", async () => {
    await request({ key: "k-1" });
    const theirs = await request({ key: "k-1", as: "w2" });
    expect(theirs.headers.get(REPLAYED_HEADER)).toBeNull();
    expect(runs).toBe(2);
  });

  it("refuses the same key for another request", async () => {
    await request({ key: "k-1" });
    for (const response of [
      await request({ key: "k-1", body: { quantity: 3 } }),
      await request({ key: "k-1", id: "r2" }),
    ]) {
      expect(response.status).toBe(422);
      expect(await response.json()).toMatchObject({
        error: {
          code: "validation",
          details: { fields: [{ field: IDEMPOTENCY_HEADER }] },
        },
      });
    }
    expect(runs).toBe(1);
  });

  it("answers conflict while the first request is still running", async () => {
    let finish = () => {};
    outcome = "wait";
    gate = new Promise<void>((resolve) => (finish = resolve));
    const first = request({ key: "k-1" });
    await until(() => runs === 1);

    const meanwhile = await request({ key: "k-1" });
    expect(meanwhile.status).toBe(409);
    expect(await meanwhile.json()).toMatchObject({ error: { code: "conflict" } });

    finish();
    expect((await first).status).toBe(201);
    expect((await request({ key: "k-1" })).headers.get(REPLAYED_HEADER)).toBe("true");
    expect(runs).toBe(1);
  });

  it("takes over a claim whose request died without an answer", async () => {
    const claim = {
      callerId: "w1",
      key: "k-1",
      fingerprint: "f",
      now,
      expiresAt: new Date(now.getTime() + 86_400_000),
      staleBefore: new Date(now.getTime() - 60_000),
    };
    expect(await store.claim(claim)).toEqual({ kind: "claimed" });
    expect(await store.claim(claim)).toEqual({ kind: "in_progress" });
    const later = new Date(now.getTime() + 61_000);
    expect(
      await store.claim({ ...claim, now: later, staleBefore: new Date(later.getTime() - 60_000) }),
    ).toEqual({ kind: "claimed" });
  });

  it("stores a refusal like any answer, so a retry gets it again", async () => {
    outcome = "refuse";
    const first = await request({ key: "k-1" });
    outcome = "ok";
    const again = await request({ key: "k-1" });
    expect(first.status).toBe(409);
    expect(again.status).toBe(409);
    expect(again.headers.get(REPLAYED_HEADER)).toBe("true");
    expect(runs).toBe(1);
  });

  it("does not keep a 5xx, so a retry runs again", async () => {
    outcome = "crash";
    expect((await request({ key: "k-1" })).status).toBe(500);
    outcome = "ok";
    const retry = await request({ key: "k-1" });
    expect(retry.status).toBe(201);
    expect(retry.headers.get(REPLAYED_HEADER)).toBeNull();
    expect(runs).toBe(2);
  });

  it("runs a repeat again once the answer has expired, and the cleanup drops it", async () => {
    await request({ key: "k-1" });
    now = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    expect((await request({ key: "k-1" })).headers.get(REPLAYED_HEADER)).toBeNull();
    expect(runs).toBe(2);

    now = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    expect(await store.deleteExpired(now)).toBe(1);
    expect(store.size()).toBe(0);
  });

  it("refuses a malformed key before running", async () => {
    const response = await request({ key: "has spaces" });
    expect(response.status).toBe(422);
    expect(runs).toBe(0);
  });

  it("is ignored without a store", async () => {
    const app = new OpenAPIHono();
    app.post("/x", requirePermission(guard, "service.round.send"), idempotent({ clock }), (c) => {
      runs += 1;
      return c.json({ ok: true });
    });
    for (let i = 0; i < 2; i++) {
      await app.request("/x", {
        method: "POST",
        headers: { ...signedInAs("w1"), [IDEMPOTENCY_HEADER]: "k-1" },
      });
    }
    expect(runs).toBe(2);
  });

  it("puts the header in the OpenAPI document", () => {
    const document = testApp().getOpenAPI31Document({
      openapi: "3.1.0",
      info: { title: "test", version: "0" },
    });
    const parameters = document.paths?.["/rounds/{id}/send"]?.post?.parameters ?? [];
    expect(parameters).toContainEqual(
      expect.objectContaining({ name: "idempotency-key", in: "header", required: false }),
    );
  });
});

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(condition()).toBe(true);
}
