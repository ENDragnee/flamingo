---
id: DEC-0037
title: Redis is used only when REDIS_ENABLED is true, and stays optional
status: accepted
date: 2026-12-26
decided-by: user ("Use redis if the env for redis like REDIS_ENABLED is true. The URL only is a confusing env", 2026-12-26)
epics: [EPIC-01, EPIC-02, EPIC-03]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0037 · Redis is used only when REDIS_ENABLED is true, and stays optional

## Context

Redis was used whenever `REDIS_URL` was set, which made it unclear whether a deployment used it. The app now uses Redis for more than the guest-call limit and the `redis-sse` transport: sign-in limits, the guard's role and flag cache, and later the menu cache and the inbox. Some hosts have no Redis (ARCH-006 §4), and Redis is never the source of truth.

## Decision

The app uses Redis only when `REDIS_ENABLED=true`, which then requires `REDIS_URL`; it defaults to `false`, and `REDIS_URL` is ignored while it is off. Every feature goes through one app-wide client, `redis()` in `apps/web/src/server/redis.ts`, which is `createDisabledRedis()` when Redis is off, so no feature checks the setting and each keeps its in-memory or Postgres fallback.

## Options considered

| Option                               | For                                                                 | Against                                                     |
| ------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------- |
| An explicit `REDIS_ENABLED` (chosen) | Whether Redis is used is stated, not inferred; a stray URL is inert | One more setting                                            |
| Redis on whenever `REDIS_URL` is set | No new setting                                                      | A URL left in a file turns Redis on without anyone deciding |
| Redis required                       | One code path                                                       | Rules out shared hosts without Redis                        |

## Consequences

- `REALTIME_DRIVER=redis-sse` requires `REDIS_ENABLED=true`; start-up refuses it otherwise.
- The app opens one command connection and at most one subscriber connection, whatever uses Redis.
- With Redis off, the app behaves as on one instance: rate limits count in the process and caches miss to Postgres. With it on but down, the same fallbacks apply per command (`@waldo/redis`'s failure policy).
- Cached data that a write changes is cleared through the `cache` port in `Ctx` after the transaction commits, so use cases never import `@waldo/redis` (DEC-0024).
