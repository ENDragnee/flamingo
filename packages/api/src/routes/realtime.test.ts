import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { createMemoryRealtime } from "@waldo/realtime";
import { createAblyServer } from "@waldo/realtime/ably-server";
import { createSseRealtime } from "@waldo/realtime/sse-server";
import { fixedClock } from "@waldo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { ApiDeps } from "../deps";
import { actor, guardFor, signedInAs } from "../testing";

const guard = guardFor(
  actor("w1", "waiter", [{ permission: "service.bill.open" }]),
  actor("c1", "cashier", [{ permission: "service.round.approve" }]),
  actor("a1", "admin", "*"),
);

const appWith = (realtime: ApiDeps["realtime"]) =>
  createApp({ clock: fixedClock("2026-12-22T08:00:00Z"), guard, realtime }).app;

async function tokenFor(app: ReturnType<typeof appWith>, id: string) {
  const response = await app.request("/api/realtime/token", { headers: signedInAs(id) });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const token = (await response.json()) as { clientId: string; capability: string };
  return { ...token, capability: JSON.parse(token.capability) as Record<string, string[]> };
}

describe("GET /api/realtime/token", () => {
  afterEach(() => vi.unstubAllGlobals());

  const memory = appWith({ tokens: createMemoryRealtime<RealtimeTopic, RealtimeEvent>() });

  it("gives a waiter only the floor and their own topic, never cashier", async () => {
    const token = await tokenFor(memory, "w1");
    expect(token.clientId).toBe("w1");
    expect(token.capability).toEqual({ floor: ["subscribe"], "user:w1": ["subscribe"] });
  });

  it("gives the cashier the cashier topic", async () => {
    expect(Object.keys((await tokenFor(memory, "c1")).capability)).toEqual(["cashier", "user:c1"]);
  });

  it("signs an Ably token that may only subscribe, without calling Ably", async () => {
    const offline = vi.fn(() => Promise.reject(new Error("no network in tests")));
    vi.stubGlobal("fetch", offline);
    const ably = appWith({
      tokens: createAblyServer<RealtimeTopic, RealtimeEvent>({
        apiKey: "testapp.testkey:not-a-real-secret",
        tokenTtlMs: 60_000,
      }),
    });

    for (const id of ["w1", "c1", "a1"]) {
      const { capability } = await tokenFor(ably, id);
      // No browser token may publish, or do anything but listen.
      expect(new Set(Object.values(capability).flat())).toEqual(new Set(["subscribe"]));
    }
    expect((await tokenFor(ably, "w1")).capability).not.toHaveProperty("cashier");
    expect(offline).not.toHaveBeenCalled();
  });

  it("refuses a signed-out request", async () => {
    const response = await memory.request("/api/realtime/token");
    expect(response.status).toBe(401);
  });

  it("answers unavailable when live updates are not configured", async () => {
    const response = await appWith(undefined).request("/api/realtime/token", {
      headers: signedInAs("w1"),
    });
    expect(response.status).toBe(503);
  });
});

describe("GET /api/realtime/stream", () => {
  const memory = createMemoryRealtime<RealtimeTopic, RealtimeEvent>();
  const sse = createSseRealtime<RealtimeTopic, RealtimeEvent>({
    bus: {
      publish: (topic, event) => memory.publish(topic, event),
      subscribe: (topic, onEvent) => memory.subscribe([topic], (_t, event) => onEvent(event)),
    },
    secret: "a test secret that is long enough to sign",
    tokenTtlMs: 60_000,
  });
  const app = appWith({ tokens: sse, stream: sse.stream });

  it("streams the signals of the topics the token from /token names", async () => {
    const response = await app.request("/api/realtime/token", { headers: signedInAs("w1") });
    const { token } = (await response.json()) as { token: string; transport: string };
    const abort = new AbortController();
    const stream = await app.request(`/api/realtime/stream?token=${token}`, {
      signal: abort.signal,
    });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    const reader = stream.body!.getReader();
    await reader.read();
    await sse.publish("cashier", { type: "staff.changed", id: "hidden" });
    await sse.publish("floor", { type: "staff.changed", id: "shown" });
    const text = new TextDecoder().decode((await reader.read()).value);
    expect(text).toContain('"id":"shown"');
    expect(text).not.toContain("hidden");
    abort.abort();
  });

  it("refuses a missing or forged token", async () => {
    expect((await app.request("/api/realtime/stream")).status).toBe(401);
    expect((await app.request("/api/realtime/stream?token=a.b")).status).toBe(401);
  });

  it("answers unavailable when the transport is not SSE", async () => {
    const response = await appWith({ tokens: memory }).request("/api/realtime/stream?token=x");
    expect(response.status).toBe(503);
  });
});
