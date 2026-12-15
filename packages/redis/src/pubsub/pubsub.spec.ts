import { describe, expect, it, vi } from "vitest";
import { createGuard } from "../client/guard";
import type { CommandClient } from "../client/types";
import { jsonCodec } from "../codec/codec";
import { createKeyBuilder } from "../keys/keys";
import { createInMemoryClient, createInMemorySubscriber } from "../testing/in-memory-client";
import { createPublisher } from "./create-publisher";
import { createSubscriber } from "./create-subscriber";

const keys = createKeyBuilder({ prefix: "cdr", environment: "test" });
const now = () => 0;

function publisherOver(client: CommandClient) {
  return createPublisher({
    guard: createGuard(
      { commandTimeoutMs: 50, failureThreshold: 5, cooldownMs: 100 },
      { client, telemetry: { record: () => {} }, now },
    ),
    keys,
  });
}

describe("createPublisher", () => {
  it("encodes the message onto the channel", async () => {
    const client = createInMemoryClient(now);
    const channel = keys.channel("cache-invalidation");

    await publisherOver(client).publish(channel, { tag: "org_1" });

    expect(client.published).toEqual([{ channel, message: jsonCodec().encode({ tag: "org_1" }) }]);
  });

  it("swallows a failed publish, because the contract is at-most-once", async () => {
    const dead: CommandClient = {
      ...createInMemoryClient(now),
      publish: async () => {
        throw new Error("ECONNREFUSED");
      },
    };

    await expect(publisherOver(dead).publish(keys.channel("x"), "hello")).resolves.toBeUndefined();
  });
});

describe("createSubscriber", () => {
  it("delivers decoded messages to the handler for that channel", async () => {
    const client = createInMemorySubscriber();
    const subscriber = createSubscriber({
      client,
      telemetry: { record: () => {} },
      now,
    });
    const channel = keys.channel("cache-invalidation");
    const handler = vi.fn();

    await subscriber.subscribe<{ tag: string }>(channel, handler);
    client.emit(channel, jsonCodec().encode({ tag: "org_1" }));

    expect(handler).toHaveBeenCalledWith({ tag: "org_1" });
  });

  it("drops a message it cannot decode instead of throwing into the socket", async () => {
    const client = createInMemorySubscriber();
    const events: string[] = [];
    const subscriber = createSubscriber({
      client,
      telemetry: { record: (event) => events.push(event.outcome) },
      now,
    });
    const channel = keys.channel("cache-invalidation");
    const handler = vi.fn();

    await subscriber.subscribe(channel, handler);
    client.emit(channel, "{ not an envelope");

    expect(handler).not.toHaveBeenCalled();
    expect(events).toContain("miss");
  });

  it("keeps delivering after a handler throws", async () => {
    const client = createInMemorySubscriber();
    const subscriber = createSubscriber({
      client,
      telemetry: { record: () => {} },
      now,
    });
    const channel = keys.channel("cache-invalidation");
    const second = vi.fn();

    await subscriber.subscribe(channel, () => {
      throw new Error("handler is broken");
    });
    await subscriber.subscribe(channel, second);

    client.emit(channel, jsonCodec().encode("payload"));
    expect(second).toHaveBeenCalledWith("payload");
  });

  it("unsubscribes from the channel once its last handler goes", async () => {
    const client = createInMemorySubscriber();
    const subscriber = createSubscriber({
      client,
      telemetry: { record: () => {} },
      now,
    });
    const channel = keys.channel("cache-invalidation");

    const first = await subscriber.subscribe(channel, vi.fn());
    const last = await subscriber.subscribe(channel, vi.fn());

    await first();
    expect(client.channels.has(channel)).toBe(true);

    await last();
    expect(client.channels.has(channel)).toBe(false);
  });

  it("tells the caller about the gap a reconnect leaves", async () => {
    const client = createInMemorySubscriber();
    const subscriber = createSubscriber({
      client,
      telemetry: { record: () => {} },
      now,
    });
    const onReconnect = vi.fn();

    subscriber.onReconnect(onReconnect);
    client.reconnect();

    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});
