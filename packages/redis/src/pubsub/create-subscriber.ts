import { codecFor } from "../codec/codec";
import type { Channel } from "../keys/keys";
import type { RedisTelemetry } from "../telemetry/types";
import type { SubscriberClient } from "../client/types";
import type { Subscriber, Unsubscribe } from "./types";

export interface SubscriberDeps {
  client: SubscriberClient;
  telemetry: RedisTelemetry;
  now: () => number;
}

/**
 * Owns the subscriber-role connection and fans one `message` event out to the
 * handlers registered for that channel.
 *
 * One connection, many channels: a connection per subscription would multiply
 * sockets by features, and Redis delivers every subscribed channel on the same
 * one anyway.
 */
export function createSubscriber(deps: SubscriberDeps): Subscriber {
  const { client, telemetry, now } = deps;
  const handlers = new Map<string, Set<(raw: string) => void>>();

  client.onMessage((channel, raw) => {
    const listeners = handlers.get(channel);
    if (!listeners) return;

    for (const listener of listeners) {
      try {
        listener(raw);
      } catch (error) {
        // One bad handler must not take the delivery loop down with it, and
        // there is no caller left to throw at.
        telemetry.record({
          operation: "subscribe",
          namespace: "pubsub",
          outcome: "error",
          durationMs: 0,
          error,
        });
      }
    }
  });

  return {
    async subscribe(channel, handler, codec) {
      const decode = codecFor(codec);
      const startedAt = now();

      const listener = (raw: string): void => {
        const message = decode.decode(raw);
        // A message this process cannot decode is a message from a different
        // schema version. Dropped, counted, not thrown.
        if (message === undefined) {
          telemetry.record({
            operation: "subscribe",
            namespace: "pubsub",
            outcome: "miss",
            durationMs: 0,
          });
          return;
        }
        handler(message);
      };

      const existing = handlers.get(channel);
      if (existing) {
        existing.add(listener);
      } else {
        handlers.set(channel, new Set([listener]));
        await client.subscribe([channel]);
      }

      telemetry.record({
        operation: "subscribe",
        namespace: "pubsub",
        outcome: "ok",
        durationMs: now() - startedAt,
      });

      return unsubscribeFor(channel, listener);
    },

    onReconnect(listener) {
      client.onReconnect(listener);
    },

    async close() {
      handlers.clear();
      await client.close();
    },
  };

  function unsubscribeFor(channel: Channel, listener: (raw: string) => void): Unsubscribe {
    return async () => {
      const listeners = handlers.get(channel);
      if (!listeners) return;

      listeners.delete(listener);
      if (listeners.size > 0) return;

      handlers.delete(channel);
      await client.unsubscribe([channel]);
    };
  }
}
