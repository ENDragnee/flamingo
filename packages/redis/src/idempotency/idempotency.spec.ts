import { describe, expect, it } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createIdempotencyKeys } from "./create-idempotency";

const keys = createKeyBuilder({ prefix: "waldo", environment: "test" });
const T0 = Date.parse("2026-12-26T18:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function build(client: CommandClient = createInMemoryClient(() => T0)) {
  const guard = createGuard(
    { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
    { client, telemetry: { record: () => {} }, now: () => T0 },
  );
  const store = createIdempotencyKeys({ guard, keys });
  const claimAt = (key: string, ms = 0, fingerprint = "f1", callerId = "u1") =>
    store.claim({
      callerId,
      key,
      fingerprint,
      now: new Date(T0 + ms),
      expiresAt: new Date(T0 + ms + DAY),
      staleBefore: new Date(T0 + ms - 60_000),
    });
  return { store, claimAt };
}

const answer = { status: 201, body: '{"data":{"id":"r1","url":"/a/b"}}', contentType: null };

describe("createIdempotencyKeys", () => {
  it("lets one request hold a key, and reports it running to the rest", async () => {
    const { claimAt } = build();
    expect(await claimAt("k")).toEqual({ kind: "claimed" });
    expect(await claimAt("k", 10)).toEqual({ kind: "in_progress" });
  });

  it("replays the answer, refuses another request, and keeps callers apart", async () => {
    const { store, claimAt } = build();
    await claimAt("k");
    expect(await store.complete({ callerId: "u1", key: "k", answer, now: new Date(T0) })).toBe(
      true,
    );
    expect(await claimAt("k", 1000)).toEqual({ kind: "replay", answer });
    expect(await claimAt("k", 1000, "f2")).toEqual({ kind: "mismatch" });
    expect(await claimAt("k", 1000, "f1", "u2")).toEqual({ kind: "claimed" });
  });

  it("frees a released key, and takes over an expired or abandoned one", async () => {
    const { store, claimAt } = build();
    await claimAt("released");
    await store.release({ callerId: "u1", key: "released" });
    expect(await claimAt("released", 10)).toEqual({ kind: "claimed" });

    await claimAt("abandoned");
    expect(await claimAt("abandoned", 59_000)).toEqual({ kind: "in_progress" });
    expect(await claimAt("abandoned", 61_000)).toEqual({ kind: "claimed" });

    await claimAt("expired");
    await store.complete({ callerId: "u1", key: "expired", answer, now: new Date(T0) });
    expect(await claimAt("expired", DAY, "another request")).toEqual({ kind: "claimed" });
    expect(await claimAt("expired", DAY + 10, "another request")).toEqual({
      kind: "in_progress",
    });
  });

  it("never lets release drop an answer", async () => {
    const { store, claimAt } = build();
    await claimAt("k");
    await store.complete({ callerId: "u1", key: "k", answer, now: new Date(T0) });
    expect(await store.release({ callerId: "u1", key: "k" })).toBe(false);
    expect(await claimAt("k", 200)).toEqual({ kind: "replay", answer });
  });

  it("keeps each claim under a hashed key that expires with it", async () => {
    const client = createInMemoryClient(() => T0);
    const { claimAt } = build(client);
    await claimAt("a key with {braces} and spaces?");
    const [key, entry] = [...client.store][0] ?? [];
    expect(key).toMatch(/^waldo:test:idempotency:[0-9a-f]{64}$/);
    expect(entry?.expiresAt).toBe(T0 + DAY);
  });

  it("answers unavailable, never claimed, when Redis is down", async () => {
    const down: CommandClient = {
      ...createInMemoryClient(),
      setWithTtl: () => Promise.reject(new Error("ECONNREFUSED")),
      eval: () => Promise.reject(new Error("ECONNREFUSED")),
    };
    const { store, claimAt } = build(down);
    expect(await claimAt("k")).toEqual({ kind: "unavailable" });
    expect(await store.complete({ callerId: "u1", key: "k", answer, now: new Date(T0) })).toBe(
      false,
    );
    expect(await store.release({ callerId: "u1", key: "k" })).toBe(false);
  });
});
