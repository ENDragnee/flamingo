import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { createMemoryRealtime } from "@waldo/realtime";
import { createAblyServer } from "@waldo/realtime/ably-server";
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
