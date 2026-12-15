# @waldo/redis

Copied from maya-flix `@etm/redis`, without its video stream leases. Reusable Redis features, as plain functions: a client with one command connection and a lazily-allocated subscriber, a
read-through cache, a shared rate limiter, pub/sub, a best-effort lock, a health snapshot, and the
one place a key string is built.

Redis can be optional: an app without `REDIS_URL` uses `createDisabledRedis()`, which gives cache
misses and per-instance rate limits (correct on one server). Never imported by client code.

Only [`src/client/connection.ts`](src/client/connection.ts) imports the driver, so `ioredis` is a
one-file decision rather than a type in every contract.

Importing this package opens no connection and reads no environment variable. `createRedis()` opens
the command connection eagerly (a wrong URL should fail near boot, not on the first cache read) and
the subscriber connection only when `subscriber()` is first called, because a connection in
subscribe mode cannot serve ordinary commands.

## Quick start

```ts
import { createRedis } from "@waldo/redis";

const redis = createRedis({
  url: env.REDIS_URL,
  keyPrefix: "flamingo", // the app's name; required
  environment: "production", // present in every key
});

const key = redis.keys.key("cache", "menu", "public");

const document = await redis.cache.getOrSet(key, { ttlMs: 60_000 }, () => loadPublicMenu());
```

## What each module is for

| Module       | Contract                                     | Notes                                                                                                                               |
| ------------ | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `client/`    | `Redis`, `CommandClient`, `SubscriberClient` | Config/deps, the connection roles, the timeout + circuit breaker every command passes through (`guard.ts`), and the driver adapter. |
| `keys/`      | `KeyBuilder`                                 | The only file that builds a key. Closed namespace set, `<keyPrefix>:<env>` prefix, Cluster hash tags, a length cap.                 |
| `codec/`     | `Codec<T>`                                   | The versioned `{ v, d }` envelope. A version bump turns a shape change into a miss instead of a crash.                              |
| `cache/`     | `Cache`                                      | `get`/`set`/`getOrSet` (in-process single-flight)/`del`/`delByTag`. TTL is required by the type.                                    |
| `ratelimit/` | `RateLimiter`                                | Fixed window + optional block, atomic in one Lua call, with an in-process fallback for an outage.                                   |
| `pubsub/`    | `Publisher`, `Subscriber`                    | At-most-once fanout. Not a queue — see below.                                                                                       |
| `lock/`      | `LockManager`, `Lock`                        | Single-instance lock with a fencing token and compare-and-delete release.                                                           |
| `health/`    | `RedisHealth`                                | A snapshot, not an HTTP response. Reports `evicted_keys` and `maxmemory-policy`.                                                    |
| `telemetry/` | `RedisEvent`, `RedisTelemetry`               | Structured events; the app decides whether they become logs or metrics.                                                             |

## Failure policy

Every capability declares what an outage means for it, because the alternative is each call site
deciding by accident:

| Capability      | On failure                                              | Why                                                                                                             |
| --------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `cache.*`       | Fail open — a miss                                      | A cache outage should cost latency, not availability                                                            |
| `rateLimit.hit` | **Degrade** — in-process counter, `degraded: true`      | Fail-open re-opens the risk the shared store exists to close; fail-closed 429s everyone because a cache is down |
| `publish`       | Swallow                                                 | At-most-once by contract                                                                                        |
| `subscribe`     | Auto-resubscribe, and surface the gap via `onReconnect` | A resubscribed consumer has missed messages                                                                     |
| `lock.acquire`  | Fail closed — `null`                                    | Never report holding a lease you do not hold                                                                    |
| `health()`      | `status: "down"`                                        | The one thing that must not pretend                                                                             |

Two mechanics make that real rather than aspirational: a tight `commandTimeoutMs` (250ms default —
fail-open is meaningless if the failure takes 30 seconds to arrive) and a circuit breaker, so during
an outage the first few commands pay the timeout and the rest short-circuit.

## What this is not

- **Not a queue or a job runner.** Scheduled work runs from `/api/cron/*` (docs/architecture §8.6).
- **Not a session store of its own.** Better Auth owns sessions in Postgres.
- **Not a source of truth.** Everything in Redis can be lost; Postgres constraints still stop
  doubles when idempotency replay is off.
- **Not Redlock.** For correctness-critical mutual exclusion (cron jobs) use a Postgres advisory
  lock: the database is already the source of truth and already in the transaction.

## Tests

```sh
pnpm --filter @waldo/redis test                                        # hermetic, no server
docker compose up -d redis
REDIS_TEST_URL=redis://localhost:6379 pnpm --filter @waldo/redis test   # + integration
```

The unit specs run against an in-memory `CommandClient`
([`src/testing/in-memory-client.ts`](src/testing/in-memory-client.ts), not exported — consumers mock
the contracts with object literals). It reimplements this package's Lua scripts in TypeScript, which
is explicitly _not_ proof of atomicity: that is what
[`src/client/integration.spec.ts`](src/client/integration.spec.ts) is for, and it skips itself
unless `REDIS_TEST_URL` is set.
