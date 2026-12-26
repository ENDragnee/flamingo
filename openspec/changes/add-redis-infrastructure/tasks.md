# Tasks

## 1. FEATURE-1001 · The switch, the client, limits and the access cache

- [x] 1.1 [backend] Add `REDIS_ENABLED` to the env schema (DEC-0037), needing a `redis://` or `rediss://` `REDIS_URL` when on and ignoring it when off, with one shared client, `redis()`, that is `createDisabledRedis` when off; verify with `env-schema.test.ts`
- [x] 1.2 [backend] Pass `authRateLimitStore(redis)` to Better Auth as `rateLimitStore` (`ratelimit:auth:*`); verify with `auth-rate-limit.test.ts` that it allows the limit, refuses past it and counts each key apart
- [x] 1.3 [backend] Cache the guard's role grants and a person's flags for 60 s, and add the `Ctx.cache.invalidate` port that role, staff and flag use cases await after commit; verify with `access-cache.test.ts` that an edit through the API applies to the next request and a deactivated account is refused at once
- [x] 1.4 [shared] Turn Redis on in server tests only when `TEST_REDIS_URL` is set, with a key prefix per test file (PR #52)

## 2. FEATURE-1002 · The orderable menu in Redis

Depends on: FEATURE-1001.

- [x] 2.1 [backend] Cache `menu.listOrderable` under a menu generation (`cache:menu:gen`, `cache:menu:orderable:{generation}`, 60 s) and clear it with `{ kind: "menu" }` on every menu write; verify with `menu-cache.test.ts` that sold out shows on the next read (PR #53)

## 3. FEATURE-1003 · Idempotency in Redis

Depends on: FEATURE-1001.

- [x] 3.1 [backend] Keep `idempotent()` answers in Redis (`idempotency:{sha256}`, 24 h, `SET NX PX`) when it is on, falling back to the `IdempotencyKey` table per request while Redis is down (DEC-0038); verify replay, a different request with the same key, a repeat while running, and Redis down (PR #54)

## 4. FEATURE-1004 · The signal outbox

Depends on: FEATURE-1001.

- [x] 4.1 [backend] Add `OutboxMessage` and `currentTx()` with `beforeCommit` and `afterCommit` hooks to `withTx`, skipped on a throw or a refusal; verify with `outbox-store.test.ts` that the hooks run in order and a rolled-back write stores nothing
- [x] 4.2 [backend] Write each request's signals as one outbox row inside the transaction, send them after the response and mark the row sent; add the per-minute `outbox` job (30 s grace, give up after 1 h, delete sent rows after 24 h, `FOR UPDATE SKIP LOCKED`); verify that a failed send is resent by the job (PR #55)

## 5. FEATURE-1005 · Records on a person's own topic

Depends on: FEATURE-1004.

- [x] 5.1 [backend] Carry the notification (or `dismissed: true`) in `notification.changed` and the call in `call.changed` on `user:{id}`, and strip every other topic to `{ type, id }` with `signalFor` (DEC-0039); verify a shared topic never carries data
- [x] 5.2 [frontend] Apply those payloads by id with `applyLivePayload`, remembering dismissals so a late copy cannot bring one back; verify with its unit tests (PR #56)

## 6. FEATURE-1006 · Each person's inbox in Redis

Depends on: FEATURE-1005.

- [x] 6.1 [backend] Cache `listNotifications` per person (`cache:inbox:{userId}`, 60 s), cleared through `{ kind: "inbox", userId }` by the notifier's `cleared()` after commit and by dismiss; give `GuestCtx` a `cache`; verify the inbox shows a new notification on the next read (PR #57)

## 7. FEATURE-1007 · Integration

Depends on: FEATURE-1002, FEATURE-1003, FEATURE-1006.

- [x] 7.1 [backend] Merge both lanes, clearing the menu cache and marking the `menu` tag stale after the commit (design.md D1); verify the menu tests with Redis off and on
- [x] 7.2 [shared] Run the full suite at concurrency 1 with Redis off and with `TEST_REDIS_URL` set, and the end-to-end tests with `REDIS_ENABLED=true`; all pass
