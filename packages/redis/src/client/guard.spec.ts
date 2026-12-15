import { describe, expect, it, vi } from "vitest";
import type { CommandClient } from "./types";
import { createGuard } from "./guard";
import type { RedisEvent } from "../telemetry/types";

function setup(options: {
  run: (client: CommandClient) => Promise<string>;
  failureThreshold?: number;
  commandTimeoutMs?: number;
}) {
  let clock = 0;
  const events: RedisEvent[] = [];
  const client = {} as CommandClient;

  const guard = createGuard(
    {
      commandTimeoutMs: options.commandTimeoutMs ?? 50,
      failureThreshold: options.failureThreshold ?? 2,
      cooldownMs: 1_000,
    },
    {
      client,
      telemetry: { record: (event) => events.push(event) },
      now: () => clock,
    },
  );

  return {
    guard,
    events,
    advance: (ms: number) => {
      clock += ms;
    },
    call: () =>
      guard.execute<string>({
        operation: "get",
        namespace: "cache",
        run: options.run,
        fallback: () => "fallback",
      }),
  };
}

describe("createGuard", () => {
  it("returns the command's value and reports the outcome", async () => {
    const { call, events } = setup({ run: async () => "value" });

    await expect(call()).resolves.toBe("value");
    expect(events).toEqual([expect.objectContaining({ operation: "get", outcome: "ok" })]);
  });

  it("falls back when the command rejects", async () => {
    const { call, events } = setup({
      run: async () => {
        throw new Error("ECONNREFUSED");
      },
    });

    await expect(call()).resolves.toBe("fallback");
    expect(events[0]).toMatchObject({ outcome: "error" });
  });

  it("falls back on a command that never settles, without waiting for it", async () => {
    vi.useFakeTimers();
    try {
      const { call, events } = setup({
        run: () => new Promise<string>(() => {}),
        commandTimeoutMs: 25,
      });

      const pending = call();
      await vi.advanceTimersByTimeAsync(30);

      await expect(pending).resolves.toBe("fallback");
      expect(events[0]).toMatchObject({ outcome: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("short-circuits once the failure threshold is reached, then probes after the cooldown", async () => {
    const run = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const { call, events, advance, guard } = setup({ run, failureThreshold: 2 });

    await call();
    await call();
    expect(guard.breakerOpen()).toBe(true);

    // The third call never reaches the server: that is the difference between
    // "Redis is down and we are slower" and "Redis is down and so are we".
    await expect(call()).resolves.toBe("fallback");
    expect(run).toHaveBeenCalledTimes(2);
    expect(events.at(-1)).toMatchObject({ outcome: "short-circuited" });

    advance(1_001);
    await call();
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("closes the breaker again once a probe succeeds", async () => {
    let fail = true;
    const { call, advance, guard } = setup({
      run: async () => {
        if (fail) throw new Error("ECONNREFUSED");
        return "value";
      },
      failureThreshold: 2,
    });

    await call();
    await call();
    expect(guard.breakerOpen()).toBe(true);

    advance(1_001);
    fail = false;

    await expect(call()).resolves.toBe("value");
    expect(guard.breakerOpen()).toBe(false);
  });

  it("never lets a telemetry failure break a command", async () => {
    const guard = createGuard(
      { commandTimeoutMs: 50, failureThreshold: 2, cooldownMs: 100 },
      {
        client: {} as CommandClient,
        telemetry: {
          record: () => {
            throw new Error("collector is down");
          },
        },
        now: () => 0,
      },
    );

    await expect(
      guard.execute<string>({
        operation: "get",
        namespace: "cache",
        run: async () => "value",
        fallback: () => "fallback",
      }),
    ).resolves.toBe("value");
  });
});
