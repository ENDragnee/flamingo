import { describe, expect, it } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createLockManager } from "./create-lock";
import type { LockManager } from "./types";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });

describe("createLockManager", () => {
  let clock = 0;
  const now = () => clock;
  let tokens = 0;

  function build(client: CommandClient): LockManager {
    return createLockManager({
      guard: createGuard(
        { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
        { client, telemetry: { record: () => {} }, now },
      ),
      keys,
      randomToken: () => `token-${++tokens}`,
    });
  }

  it("hands the lease to one caller and null to the next", async () => {
    const locks = build(createInMemoryClient(now));
    const key = keys.key("lock", "audit-partition", "2026-10");

    const held = await locks.acquire(key, { ttlMs: 5_000 });
    expect(held?.token).toBeDefined();
    await expect(locks.acquire(key, { ttlMs: 5_000 })).resolves.toBeNull();
  });

  it("releases only its own lease", async () => {
    const client = createInMemoryClient(now);
    const locks = build(client);
    const key = keys.key("lock", "job", "nightly");

    const first = await locks.acquire(key, { ttlMs: 1_000 });
    // The lease expires and someone else takes it — the classic case a bare
    // `DEL` would get wrong.
    clock += 1_001;
    const second = await locks.acquire(key, { ttlMs: 1_000 });

    await first?.release();

    expect(await client.get(key)).toBe(second?.token);
  });

  it("extends only while it still holds the lease", async () => {
    const locks = build(createInMemoryClient(now));
    const key = keys.key("lock", "job", "nightly");

    const held = await locks.acquire(key, { ttlMs: 1_000 });
    await expect(held?.extend(5_000)).resolves.toBe(true);

    clock += 6_000;
    await expect(held?.extend(1_000)).resolves.toBe(false);
  });

  it("hands out no lease when Redis cannot answer", async () => {
    const dead: CommandClient = {
      ...createInMemoryClient(now),
      setWithTtl: async () => {
        throw new Error("ECONNREFUSED");
      },
    };

    // Fail closed to "no lock": the contract never reports holding a lease it
    // does not hold.
    await expect(
      build(dead).acquire(keys.key("lock", "job", "nightly"), { ttlMs: 1_000 }),
    ).resolves.toBeNull();
  });
});
