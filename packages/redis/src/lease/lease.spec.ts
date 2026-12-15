import { beforeEach, describe, expect, it } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createLeaseManager } from "./create-lease";
import type { LeaseManager } from "./types";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });
const KEY = keys.key("lock", "lease", "dataset", "d1");

const GETU = { userId: "u1", displayName: "Getu" };
const OTHER = { userId: "u2", displayName: "Sara" };

describe("createLeaseManager", () => {
  let clock = 0;
  const now = () => clock;
  let tokens = 0;

  beforeEach(() => {
    clock = 0;
  });

  function build(client: CommandClient): LeaseManager {
    return createLeaseManager({
      guard: createGuard(
        { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
        { client, telemetry: { record: () => {} }, now },
      ),
      keys,
      randomToken: () => `token-${++tokens}`,
      now,
    });
  }

  it("hands the claim to the first caller with a token only they see", async () => {
    const leases = build(createInMemoryClient(now));

    const result = await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    expect(result).toMatchObject({ acquired: true });
    if (!result.acquired) throw new Error("expected the lease");
    expect(result.token).toBeDefined();
    expect(result.expiresAt).toBe(30_000);
  });

  it("tells the next caller who holds it, not just that it is taken", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    const result = await leases.acquire(KEY, { holder: OTHER, ttlMs: 30_000 });

    // The whole reason this is not `LockManager`: a banner has to be able to
    // say *"Getu is editing this"*, and `null` cannot.
    expect(result).toEqual({
      acquired: false,
      holder: { holder: GETU, expiresAt: 30_000, acquiredAt: 0 },
    });
  });

  it("never hands the holder's token to anyone else", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    const result = await leases.acquire(KEY, { holder: OTHER, ttlMs: 30_000 });

    expect(JSON.stringify(result)).not.toContain("token-");
  });

  it("extends rather than refuses when the same holder asks again", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    clock = 10_000;
    const again = await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    // A client that reconnected and re-declared its claim must not be told it
    // is contending with itself.
    expect(again).toMatchObject({ acquired: true });
    // And it is still the *same* editing session: resetting this would make
    // "held for" restart on every reconnect, which is exactly when it matters.
    expect(again).toMatchObject({ acquiredAt: 0, expiresAt: 40_000 });
  });

  it("starts the clock afresh when someone else takes it after an expiry", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    clock = 30_001;
    const taken = await leases.acquire(KEY, { holder: OTHER, ttlMs: 30_000 });

    expect(taken).toMatchObject({ acquired: true, acquiredAt: 30_001 });
  });

  it("lets the next person take it once it has expired", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    clock = 30_001;
    await expect(leases.acquire(KEY, { holder: OTHER, ttlMs: 30_000 })).resolves.toMatchObject({
      acquired: true,
    });
  });

  it("renews only for the token that holds it", async () => {
    const leases = build(createInMemoryClient(now));
    const held = await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });
    if (!held.acquired) throw new Error("expected the lease");

    await expect(leases.renew(KEY, held.token, 30_000)).resolves.toBe(true);
    // The token, not the holder: a second tab belonging to the same person
    // does not hold this claim, and a fencing token exists to say so.
    await expect(leases.renew(KEY, "token-999", 30_000)).resolves.toBe(false);
  });

  it("reports a lost claim rather than pretending it survived", async () => {
    const leases = build(createInMemoryClient(now));
    const held = await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });
    if (!held.acquired) throw new Error("expected the lease");

    clock = 30_001;
    await leases.acquire(KEY, { holder: OTHER, ttlMs: 30_000 });

    // `false` is the signal a client acts on: stop presenting yourself as the
    // holder and re-read.
    await expect(leases.renew(KEY, held.token, 30_000)).resolves.toBe(false);
  });

  it("releases only its own claim", async () => {
    const client = createInMemoryClient(now);
    const leases = build(client);
    const held = await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });
    if (!held.acquired) throw new Error("expected the lease");

    await leases.release(KEY, "token-999");
    expect(await leases.read(KEY)).not.toBeNull();

    await leases.release(KEY, held.token);
    // A bare `DEL` after an expiry releases the *next* person's claim, which
    // is the classic way a lock "works" in tests and silently stops excluding
    // anything in production.
    expect(await leases.read(KEY)).toBeNull();
  });

  it("reads the holder and the expiry in one answer", async () => {
    const leases = build(createInMemoryClient(now));
    await leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 });

    clock = 5_000;
    // The expiry is an instant, not a countdown: reading five seconds later
    // reports the same moment. Two round trips would be two answers about
    // different instants — a lease that expired in between reads back as a
    // holder with a negative expiry, a state that has never existed.
    await expect(leases.read(KEY)).resolves.toEqual({
      holder: GETU,
      acquiredAt: 0,
      expiresAt: 30_000,
    });
  });

  it("reads nothing for an unheld entity", async () => {
    await expect(build(createInMemoryClient(now)).read(KEY)).resolves.toBeNull();
  });

  it("fails closed to no lease when Redis cannot answer", async () => {
    const client = createInMemoryClient(now);
    client.eval = () => Promise.reject(new Error("connection lost"));
    const leases = build(client);

    // "No lease" degrades to "no editing banner" and never to "unsafe write",
    // because the row's revision is what actually stands between two writers.
    await expect(leases.acquire(KEY, { holder: GETU, ttlMs: 30_000 })).resolves.toEqual({
      acquired: false,
      holder: null,
    });
    await expect(leases.read(KEY)).resolves.toBeNull();
    await expect(leases.renew(KEY, "token-1", 30_000)).resolves.toBe(false);
    await expect(leases.release(KEY, "token-1")).resolves.toBeUndefined();
  });

  it("shows no holder for a value it cannot make sense of", async () => {
    const client = createInMemoryClient(now);
    const leases = build(client);
    client.store.set(KEY, { value: "not json", expiresAt: 30_000 });

    // "There is something here and we cannot tell whose it is" has the same
    // correct response as "nobody is editing".
    await expect(leases.read(KEY)).resolves.toBeNull();
  });
});
