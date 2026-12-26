import { randomUUID } from "node:crypto";
import { createCache } from "../cache/create-cache";
import { createHealthCheck } from "../health/health";
import { createIdempotencyKeys } from "../idempotency/create-idempotency";
import { createKeyBuilder } from "../keys/keys";
import { createLeaseManager } from "../lease/create-lease";
import { createLockManager } from "../lock/create-lock";
import { createPublisher } from "../pubsub/create-publisher";
import { createSubscriber } from "../pubsub/create-subscriber";
import type { Subscriber } from "../pubsub/types";
import { createLocalWindow } from "../ratelimit/local-window";
import { createRateLimiter } from "../ratelimit/create-rate-limiter";
import type { RedisTelemetry } from "../telemetry/types";
import { createDriver, type ConnectionConfig, type Driver } from "./connection";
import { createGuard } from "./guard";
import { RedisUnavailableError } from "./errors";
import type { Redis, RedisConfig, RedisDeps } from "./types";

/** Low: fail-open costs nothing if the failure arrives quickly. */
const DEFAULT_COMMAND_TIMEOUT_MS = 250;
const DEFAULT_CONNECT_TIMEOUT_MS = 2_000;
/** One retry, not five — a retry storm turns a degraded server into an outage. */
const DEFAULT_MAX_RETRIES_PER_REQUEST = 1;
/** Consecutive failures before commands stop paying the timeout. */
const DEFAULT_FAILURE_THRESHOLD = 5;
const DEFAULT_BREAKER_COOLDOWN_MS = 5_000;

/**
 * Builds the client.
 *
 * Nothing happens at import time and no environment variable is read here: the
 * caller owns configuration, which is what lets the app build one from
 * `serverEnv()` while a test or a script builds its own.
 *
 * The command connection is opened here rather than lazily, so a wrong URL
 * fails near boot instead of on the first cache read. The subscriber
 * connection is not: it is allocated by the first `subscriber()` call, because
 * a connection in subscribe mode cannot serve ordinary commands.
 */
export function createRedis(config: RedisConfig, deps: RedisDeps = {}): Redis {
  const telemetry: RedisTelemetry = deps.telemetry ?? { record: () => {} };
  const now = deps.now ?? Date.now;
  const randomToken = deps.randomToken ?? (() => randomUUID());

  const keys = createKeyBuilder({
    prefix: config.keyPrefix,
    environment: config.environment,
  });

  const resolved: ConnectionConfig = {
    ...config,
    commandTimeoutMs: config.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
    connectTimeoutMs: config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest: config.maxRetriesPerRequest ?? DEFAULT_MAX_RETRIES_PER_REQUEST,
  };

  // Built only when the caller supplied no client of its own, so a test that
  // injects a fake never opens a socket.
  const driver: Driver | undefined = deps.client
    ? undefined
    : createDriver(resolved, { telemetry, now });
  const client = deps.client ?? driver?.command;

  if (!client) {
    throw new RedisUnavailableError("createRedis could not build a command connection", "error");
  }

  const guard = createGuard(
    {
      commandTimeoutMs: resolved.commandTimeoutMs,
      failureThreshold: config.breaker?.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD,
      cooldownMs: config.breaker?.cooldownMs ?? DEFAULT_BREAKER_COOLDOWN_MS,
    },
    { client, telemetry, now },
  );

  const rateLimitFallback = createLocalWindow({}, now);
  let subscriberInstance: Subscriber | undefined;

  return {
    keys,
    cache: createCache({ guard, keys }),
    rateLimit: createRateLimiter({ guard, keys, fallback: rateLimitFallback }),
    publisher: createPublisher({ guard, keys }),
    lock: createLockManager({ guard, keys, randomToken }),
    lease: createLeaseManager({ guard, keys, randomToken, now }),
    idempotency: createIdempotencyKeys({ guard, keys }),
    health: createHealthCheck({ guard, now }),

    subscriber() {
      if (subscriberInstance) return subscriberInstance;

      const factory = deps.subscriberFactory ?? driver?.createSubscriber;
      if (!factory) {
        throw new RedisUnavailableError(
          "No subscriber connection is available: pass deps.subscriberFactory when supplying deps.client",
          "error",
        );
      }

      subscriberInstance = createSubscriber({
        client: factory(),
        telemetry,
        now,
      });
      return subscriberInstance;
    },

    async quit() {
      // Subscriber first: a handler firing during teardown would run against
      // half-closed state.
      if (subscriberInstance) {
        const subscriber = subscriberInstance;
        subscriberInstance = undefined;
        await subscriber.close();
      }
      await client.close();
    },
  };
}
