import { describe, expect, it } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { createInMemoryClient } from "../testing/in-memory-client";
import { createHealthCheck } from "./health";

const now = () => 0;

function build(client: CommandClient) {
  return createHealthCheck({
    guard: createGuard(
      { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
      { client, telemetry: { record: () => {} }, now },
    ),
    now,
  });
}

const INFO = [
  "used_memory:1048576",
  "connected_clients:4",
  "maxmemory_policy:noeviction",
  "evicted_keys:0",
].join("\r\n");

describe("createHealthCheck", () => {
  it("reports up, with the numbers an operator needs", async () => {
    const client = createInMemoryClient(now);
    client.infoBody = INFO;

    await expect(build(client)()).resolves.toMatchObject({
      status: "up",
      usedMemoryBytes: 1_048_576,
      connectedClients: 4,
      maxmemoryPolicy: "noeviction",
      evictedKeys: 0,
    });
  });

  it("reports degraded while the server is evicting", async () => {
    const client = createInMemoryClient(now);
    // On an instance configured `noeviction` by design, an eviction means a
    // rate-limit counter or a lock has silently disappeared.
    client.infoBody = INFO.replace("evicted_keys:0", "evicted_keys:17");

    await expect(build(client)()).resolves.toMatchObject({
      status: "degraded",
      evictedKeys: 17,
    });
  });

  it("reports down when the server does not answer", async () => {
    const dead: CommandClient = {
      ...createInMemoryClient(now),
      ping: async () => {
        throw new Error("ECONNREFUSED");
      },
    };

    await expect(build(dead)()).resolves.toMatchObject({
      status: "down",
      error: "ECONNREFUSED",
    });
  });

  it("still reports up when INFO is unavailable", async () => {
    const partial: CommandClient = {
      ...createInMemoryClient(now),
      info: async () => {
        throw new Error("ERR unknown command");
      },
    };

    await expect(build(partial)()).resolves.toMatchObject({ status: "up" });
  });
});
