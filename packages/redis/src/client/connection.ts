import { Redis as IORedis, type RedisOptions } from "ioredis";
import type { RedisTelemetry } from "../telemetry/types";
import type { CommandClient, RedisConfig, SubscriberClient } from "./types";

/**
 * The only file that knows which driver this package uses.
 *
 * Everything above it depends on `CommandClient`/`SubscriberClient`, so a
 * driver swap is a rewrite of this file and nothing else. ESLint enforces the
 * boundary — see `eslint.config.js`.
 */

export interface ConnectionConfig extends RedisConfig {
  commandTimeoutMs: number;
  connectTimeoutMs: number;
  maxRetriesPerRequest: number;
}

export interface ConnectionDeps {
  telemetry: RedisTelemetry;
  now: () => number;
}

export interface Driver {
  command: CommandClient;
  /** Allocates a second connection in subscribe mode. */
  createSubscriber(): SubscriberClient;
}

export function createDriver(config: ConnectionConfig, deps: ConnectionDeps): Driver {
  const options = toDriverOptions(config);
  const connection = new IORedis(config.url, options);

  // Without a listener, a socket error is an unhandled `error` event and the
  // process exits — during a Redis blip, which is the one failure this package
  // exists to survive.
  attachErrorReporting(connection, deps, "command");

  return {
    command: toCommandClient(connection),
    createSubscriber() {
      const subscriber = connection.duplicate();
      attachErrorReporting(subscriber, deps, "subscriber");
      return toSubscriberClient(subscriber);
    },
  };
}

function toDriverOptions(config: ConnectionConfig): RedisOptions {
  return {
    // The driver's own ceiling. `client/guard.ts` races it as well: this one
    // covers a slow server, the race covers a driver that never settles.
    commandTimeout: config.commandTimeoutMs,
    connectTimeout: config.connectTimeoutMs,
    maxRetriesPerRequest: config.maxRetriesPerRequest,
    // Queue while reconnecting, but only briefly: `commandTimeout` applies to
    // queued commands too, so a caller waits its ceiling and no longer.
    enableOfflineQueue: true,
    // Connect eagerly, so a misconfigured URL fails near boot rather than on
    // the first cache read.
    lazyConnect: false,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
    ...(config.tls
      ? {
          tls: {
            rejectUnauthorized: config.tls.rejectUnauthorized ?? true,
            ...(config.tls.ca ? { ca: config.tls.ca } : {}),
          },
        }
      : {}),
  };
}

function attachErrorReporting(
  connection: IORedis,
  deps: ConnectionDeps,
  role: "command" | "subscriber",
): void {
  connection.on("error", (error: unknown) => {
    deps.telemetry.record({
      operation: "connect",
      namespace: role,
      outcome: "error",
      durationMs: 0,
      error,
    });
  });

  connection.on("ready", () => {
    deps.telemetry.record({
      operation: "connect",
      namespace: role,
      outcome: "ok",
      durationMs: 0,
    });
  });
}

function toCommandClient(connection: IORedis): CommandClient {
  return {
    get: (key) => connection.get(key),

    async setWithTtl(key, value, ttlMs, ifAbsent) {
      const result = ifAbsent
        ? await connection.set(key, value, "PX", ttlMs, "NX")
        : await connection.set(key, value, "PX", ttlMs);
      return result === "OK";
    },

    unlink: (keys) => connection.unlink(...keys),
    sadd: (key, members) => connection.sadd(key, ...members),
    smembers: (key) => connection.smembers(key),
    pexpire: (key, ttlMs) => connection.pexpire(key, ttlMs),

    eval: (script, keys, args) => connection.eval(script, keys.length, ...keys, ...args),

    publish: (channel, message) => connection.publish(channel, message),
    ping: () => connection.ping(),
    info: (section) => (section ? connection.info(section) : connection.info()),

    async close() {
      try {
        await connection.quit();
      } catch {
        // `quit` fails when the socket is already gone, which is not a reason
        // to fail a shutdown. `disconnect` is idempotent.
        connection.disconnect();
      }
    },
  };
}

function toSubscriberClient(connection: IORedis): SubscriberClient {
  return {
    async subscribe(channels) {
      await connection.subscribe(...channels);
    },

    async unsubscribe(channels) {
      await connection.unsubscribe(...channels);
    },

    onMessage(listener) {
      connection.on("message", (channel: string, message: string) => {
        listener(channel, message);
      });
    },

    onReconnect(listener) {
      // `ready` after a reconnect, not `connect`: ioredis re-subscribes for us,
      // and the gap in delivery is what the listener is being told about.
      connection.on("ready", () => listener());
    },

    async close() {
      try {
        await connection.quit();
      } catch {
        connection.disconnect();
      }
    },
  };
}
