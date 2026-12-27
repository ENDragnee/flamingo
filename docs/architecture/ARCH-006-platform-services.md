---
id: ARCH-006
title: Platform services
status: draft
updated: 2026-12-27
---

# ARCH-006 · Platform services

The cross-cutting packages: database, auth, realtime, Redis, payments, background jobs, audit, settings and feature flags. The decisions are DEC-0014, DEC-0015, DEC-0018, DEC-0019, DEC-0026, DEC-0027 and DEC-0037.

## 1. Database (`@waldo/db`)

- Prisma 7 with the `prisma-client` generator (ESM, output in `src/generated/prisma`) and `@prisma/adapter-pg` over a `pg` pool. No Rust query engine, so the build stays small for shared hosting.
- Multi-file schema in `prisma/schema/`. Hand-written SQL (constraints, triggers) goes into migrations made with `--create-only`.
- Two database users: the one that owns the tables and runs migrations, and a login in the role `flamingo_app` for the running app. A migration creates that role (without a login) with `UPDATE`/`DELETE` revoked on the append-only tables; a deployment adds its login with `CREATE ROLE … LOGIN PASSWORD … IN ROLE flamingo_app`. A host that does not let the migration user create roles skips it with a notice, and the append-only triggers, which hold for the owner too, still apply. Local development connects as the owner.
- Helpers: `withTx(db, fn)` (interactive transaction, serializable only where a use case asks for it), `conditionalUpdate()`, `lockRow(tx, table, id)` (`SELECT … FOR UPDATE` through `$queryRaw`, used for per-room-type availability), and `advisoryLock(tx, key)` for cron jobs.
- Seeders: `pnpm db:seed` (`apps/web/scripts/seed-demo.mjs`, data in `demo-data.ts`: the v2 prototype's menu, 4 sections and 15 tables; adds only missing rows, so it is safe to run again; later epics add their own demo data, such as rooms) and `pnpm seed:admin` (`seedFirstAdmin()`: the first admin, from `ADMIN_SEED_EMAIL` and `ADMIN_SEED_PASSWORD`, with `mustChangePassword`; does nothing once an admin exists).

## 2. Auth (`@waldo/auth`)

Built on Better Auth 1.7.31, pinned exactly (EPIC-01/D2 lists the settings and what the pinned version changed). The package is generic: `createAuth({ prisma, config, defaultRole, generateId, userFields?, rateLimitStore?, onSignInFailed?, onPasswordChanged?, plugins? })` takes every value from the app and has no defaults.

- **Adapter:** `prismaAdapter(prisma, { provider: "postgresql" })`. Ids come from the app's `generateId` (Flamingo passes UUID v7 `newId()`) through `advanced.database.generateId`, so they match the `@db.Uuid` columns.
- **Sessions:** database sessions, `disableSessionRefresh: true` (a session ends `sessionExpirySeconds` after sign-in) and the cookie cache off, so a ban or revocation takes effect on the next request.
- **Do not pass `secondaryStorage`:** when it is set, Better Auth stores sessions there instead of Postgres. Shared rate-limit counters go through `rateLimitStore`, whose one method `consume(key, rule)` counts and checks atomically (Better Auth 1.7 dropped separate `get` and `set`). Without it, counters stay in the process, which is right for one instance. Flamingo always passes one, `authRateLimitStore(redis)` (`apps/web/src/server/auth-rate-limit.ts`), on the app's Redis client (§4): one `rateLimit.hit` per call under `ratelimit:auth:*`, shared across instances when Redis is on and in-process when it is off. Better Auth's limiter itself runs only in production.
- **Deactivated accounts:** the admin plugin answers a banned account's sign-in with 403 `BANNED_USER`. The package's `hideDeactivatedAccounts` plugin refuses it first with the exact wrong-password response (401 `INVALID_EMAIL_OR_PASSWORD`), after hashing the typed password so the timing matches.
- **Admin endpoints:** none are served (`disabledPaths`), because the plugin checks its own role list and the app's roles are in its database (EPIC-01/D2). Staff use cases manage accounts instead (`packages/core/src/staff`, ARCH-005): they write the user, its credential `Account` (a `hashPassword` hash, passed in by the app), its sessions and the audit entry with Prisma in one transaction. Deactivating sets `banned` and deletes the sessions; a password reset sets `mustChangePassword` and deletes them too. Routes: `GET`/`POST /api/v1/staff`, `PATCH /api/v1/staff/{id}`, and `POST /api/v1/staff/{id}/deactivate`, `/reactivate` and `/password-reset`.
- **Password change:** a new password equal to the current one is refused, and `onPasswordChanged` tells the app after a change; Flamingo clears `mustChangePassword` there.
- **Exports:** `./server` (`createAuth`, `createSessionAuthenticator`, `hashPassword`, `AUTH_BASE_PATH`, `INVALID_CREDENTIALS`, `PASSWORD_UNCHANGED`), `./client` (`createAccountClient`).
- **Mounting:** `apps/web/src/server/auth.ts` builds Flamingo's instance and adds `nextCookies()`, because packages do not import Next. `@waldo/api` sends `/api/auth/*` to `auth.handler` when `authHandler` is in its deps.

## 3. Realtime (`@waldo/realtime`)

- Port: `publish(topic, event)` on the server and `subscribe(topics, onEvent, onState)` in the browser, with `onState` reporting `connecting`, `connected` or `disconnected`. Events are signals only, `{ type: "staff.changed", id }` or `{ type: "role.changed", id: key }`: the record's kind and id, never its data (`realtimeEventSchema` in `@waldo/contracts`). The one exception is a person's own `user:{id}` topic, where `notification.changed` carries the notification (or `dismissed: true`) and `call.changed` carries the call (DEC-0039); `signalFor(topic, event)` strips every other topic's events to `{ type, id }` in the collector, so a shared topic never carries data. The package is generic: topic and event types are parameters.
- Topics (`REALTIME_AREAS` in `@waldo/contracts`): `staff`, `floor`, `cashier`, `bar`, `kitchen`, `lounge`, `frontdesk`, `housekeeping`, and `user:{id}` for one person. `topicsFor(actor)` in `@waldo/capabilities` grants an area when the actor holds the permission of its screens (`REALTIME_AREA_ACCESS`: `cashier` takes `service.round.approve`, `bar` takes `service.ticket.advance` for `bar`, `lounge` takes `lounge.reservation.view`), plus their own `user:{id}`. A role edit therefore changes the topics with no list to keep in step.
- Publishing goes through an outbox (DEC-0039). A use case adds its signals to `ctx.events` inside the write's transaction; the app's collector (`apps/web/src/server/outbox.ts`) writes them as one `OutboxMessage` row through a `beforeCommit` hook of `withTx`, and once the transaction has committed sends them after the response (Next's `after()`) and marks the row sent. A failed send leaves it unsent for the `outbox` job (§6), so delivery is at least once and clients treat signals as idempotent. `withTx` drops its hooks when the callback throws or returns a refusal, so a rolled-back or refused write sends nothing. The order inside a use case: write, add signals, clear caches after the commit (`ctx.cache`, §4), publish after the response. The staff and role use cases signal `staff` on every change, and the affected accounts on their own `user:{id}` topic: the account a staff action changed, and every account holding a role that changed. Their open screens refresh at once, so a removed screen or a deactivation shows without waiting for a click. The menu use cases signal `menu.changed` (the category or item id) on `floor`, `cashier`, `bar` and `kitchen` on every menu write, and the collector also marks the `menu` cache tag stale (`revalidateTag("menu", "max")`, once per request, after the commit) for the public menu of epic 8 (EPIC-02/D5). The lounge use cases signal `reservation.changed` (the reservation id) on `lounge` and `floor`; seating also signals `bill.changed`, and `endWithBill` signals inside billing's transaction (EPIC-05/D13).
- Browser tokens: `GET /api/realtime/token` (`@waldo/api`, signed-in staff) returns the transport's token request for `topicsFor(actor)`, each topic granted `["subscribe"]` only, so no browser can publish. Ably's token requests are signed on the server with the key and last 15 minutes; the browser asks again before then, which is when a role edit or deactivation takes effect. The key never leaves the server.
- Adapters: `ably` (default on every host; `@waldo/realtime/ably-server` publishes over REST, `@waldo/realtime/ably-browser` wraps the app's `Realtime` client, made by `createAblyClient`), `redis-sse` and `memory`.
- **`redis-sse`** (VPS without Ably): `@waldo/realtime/sse-server` (`createSseRealtime`) publishes on a `SignalBus` the app supplies, here Redis pub/sub on `{REDIS_KEY_PREFIX}:{NODE_ENV}:pubsub:rt:{topic}` through the app's Redis client (§4; one subscriber connection per process, opened on first use). It requires `REDIS_ENABLED=true`. Its tokens are signed on the server (HMAC-SHA256 with `BETTER_AUTH_SECRET`, under a `realtime:` label), carry the client id, topics and end, and last 15 minutes like Ably's. `GET /api/realtime/stream?token=…` checks the token, relays the signals of its topics as `data: {topic, event}`, sends `event: ready` once it is listening and a comment every 25 s, and ends when the token does; `cache-control: no-transform` keeps compression from buffering it. `@waldo/realtime/sse-browser` (`createSseSubscriber`) opens the stream with a fresh token each time, reconnects after 1, 2, 5 then every 10 s, and drops at once on the window's `offline` and reconnects on `online`. Browsers never publish on this transport at all.
- **`memory`** (tests and local work): publishing reaches in-process subscribers before it resolves, and browsers listen over the same SSE stream, relayed from memory, so one server process serves two browsers without Redis.
- Client: `useLiveRefresh(topics)` in `apps/web/src/shared/live-refresh.client.ts` (ARCH-007 §7). The token endpoint's answer picks the transport: `transport: "sse"` for the SSE stream, anything else is an Ably token request.

## 4. Redis (`@waldo/redis`), optional

Redis is never the source of truth, and the app uses it only when `REDIS_ENABLED=true` (DEC-0037). Every feature goes through one client, `redis()` in `apps/web/src/server/redis.ts`: `createRedis()` when Redis is on, `createDisabledRedis()` when it is off, so no caller checks the setting. The app therefore opens one command connection and, for `redis-sse`, one subscriber connection. Keys are `{REDIS_KEY_PREFIX}:{NODE_ENV}:{namespace}:…`, built only by the client's key builder. With Redis off, or while it is down, each use falls back as the table says; the off fallbacks are correct on a single instance.

| Use                                                                                                                                         | Keys                                                                                         | Without Redis                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Sign-in, password-change and default auth limits (§2; production only)                                                                      | `ratelimit:auth:{Better Auth key}`                                                           | in-process window (one instance)                                                                 |
| Public form limits (per IP; the per-phone limit is in Postgres); the guest call is 10 a minute per IP (`apps/web/src/server/rate-limit.ts`) | `ratelimit:public:{bucket}:{ip}`, such as `ratelimit:public:guest-call:{ip}`                 | in-process window                                                                                |
| The guard's role with its grants (ARCH-005 §3), 60 s                                                                                        | `cache:access:role:{roleKey}`                                                                | read from Postgres on each request                                                               |
| The flags on for one person with one role, 60 s                                                                                             | `cache:access:flags:{userId}:{roleKey}`, tagged `access:flags` and `access:account:{userId}` | read from Postgres on each request                                                               |
| The orderable menu (`GET /api/v1/menu`; epic 8's public menu reads the same), 60 s, cleared by every menu write                             | `cache:menu:gen` (the current generation) and `cache:menu:orderable:{generation}`            | read from Postgres on each request; Next `use cache` with tag `menu` in front of the public page |
| Each person's inbox (their undismissed notifications, `GET /api/v1/notifications`), 60 s, cleared on notify and dismiss                     | `cache:inbox:{userId}`                                                                       | read from Postgres on each request                                                               |
| Idempotency keys (`idempotent()`, 24 h, DEC-0038)                                                                                           | `idempotency:{sha256(callerId, key)}`                                                        | the `IdempotencyKey` table, also used per request while Redis is down                            |
| Realtime fan-out (`redis-sse`, §3)                                                                                                          | `pubsub:rt:{topic}` channels                                                                 | use Ably or `memory`                                                                             |

**Clearing a cache after a write.** A use case never imports `@waldo/redis` (DEC-0024). `Ctx.cache` is a port, `invalidate(...data)`, where `data` names what the write changed: `{ kind: "role", key }`, `{ kind: "account", id }`, `{ kind: "feature-flags" }`, `{ kind: "menu" }` or `{ kind: "inbox", userId }` (`CachedData` in `packages/core/src/context.ts`). The use case awaits it after `withTx` has returned and before it answers, so a rolled-back write clears nothing and the next request, the writer's included, reads the change. The app's implementation (`appCache` in `apps/web/src/server/cache.ts`, which hands the inbox to `inbox-cache.ts` and everything else to `createAccessCache` in `access-cache.ts`) deletes the key or the tag's keys, or starts a new menu generation, and never rejects. A use case whose signals are added inside its transaction, such as the menu's `signalled()`, registers the clear as an after-commit hook through `currentTx()`, which `withTx` awaits before it returns. A clear can still lose a race with a read that began before the commit; that read stores the old menu under the old generation, where nobody looks, while an inbox read can put the old list back for up to its 60 s. The role use cases clear their role; the staff use cases clear the account; a flag update clears every cached set of flags. The TTL is a backstop for an edit made outside the use cases and for a clear that failed while Redis was down. A new cache adds a kind to `CachedData` and handles it in the app.

The session is never cached: Better Auth reads it from Postgres on every request, so a deactivated account loses access at once, and `secondaryStorage` is never passed (§2).

Cron locks use Postgres advisory locks rather than Redis, so jobs are safe on hosts without Redis.

## 5. Payments (`@waldo/payments`)

```mermaid
sequenceDiagram
  autonumber
  participant W as Waiter phone
  participant API as /api/v1
  participant B as core.billing
  participant P as Provider (Chapa / YagoutPay / simulated)
  participant WH as /api/webhooks/payments

  W->>API: POST /bill-parts/{id}/charges {method: telebirr, phone}
  API->>B: startCharge
  B->>B: INSERT GatewayCharge(pending) — unique pending per part
  B->>P: createCharge(txRef, amount, phone)
  P-->>W: USSD / app prompt on guest's phone
  loop every 3 s while the sheet is open
    W->>API: GET /charges/{id}
    API->>B: refreshCharge: if stale, P.verify(txRef)
  end
  P-)WH: webhook (signed)
  WH->>B: store GatewayEvent (unique), P.verify(txRef)
  B->>B: tx: charge → succeeded, INSERT Payment(entry=gateway, reference), part → paid, maybe close bill
  Note over B: if part already paid or charge cancelled → Payment.isOverpayment + cashier alert
```

- A charge counts as paid only after the server's own `verify` call succeeds (spec "Paid only when confirmed"). A webhook body alone is never enough.
- Three paths reach the same idempotent `settleCharge`: the webhook, the polling while the sheet is open, and the `charges-sweep` cron.
- The port is `@waldo/payments` (`PaymentProvider`: `createCharge`, `verify`, `parseWebhook`, and the optional `otp`, `closeCheckout` and `methods` capabilities), with the settlement rules (`decideSettlement`, `applySettlement`), a registry of the enabled providers, and contract tests every adapter passes. `@waldo/chapa` and `@waldo/yagoutpay` are the two real adapters; there are no refunds (DEC-0042). Admin picks the provider for each method (DEC-0041), in `/api/v1/settings/payments`; each charge keeps the provider it started with, and a method whose provider is off has no provider (503), never a fallback.
- `simulated` adapter for dev, demos and e2e. It reproduces the v2 prototype flows: a 90 s prompt, wrong PIN, low balance, guest cancels, timeout, gateway down. Chapa and YagoutPay charges time out after 180 s.
- The webhook is `POST /api/webhooks/payments/{provider}`, outside `/api/v1`: a bad signature is 401, the event is stored (phone redacted) before anything acts on it, and a replay changes nothing. A late success pays the part while it is still due and the bill is open, otherwise it is an overpayment with an alert to the cashier (EPIC-04/D9). Manual payments are listed for admin review (`/api/v1/payments/review`).
- Card (DEC-0043): with a provider set for Card (only YagoutPay, as `MASTERCARD`), a card charge takes no phone, and the provider's card form opens on the staff phone (`redirect`, kept in `formUrl`); it settles like any charge. With no provider for Card, staff type the POS approval reference (`entry = pos`); typed while a provider is set, it needs a reason and is listed for review.

## 6. Background jobs

No workers. Each job is an idempotent Route Handler that a scheduler calls (Vercel Cron, a crontab line with `curl` on a VPS, or a cPanel cron on shared hosting):

| Job             | Schedule                        | Does                                                                                                                                                                                                                                                                                                                                               |
| --------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `charges-sweep` | every minute                    | verify pending charges with no news for 20 s, charges whose provider was unreachable, and ended charges the provider may still take money for; expire pending ones past `expiresAt` (closing them at the provider when it can); settle stored but unprocessed events. It claims charges under its advisory lock and calls the providers outside it |
| `night-audit`   | daily, 1 h after check-out time | post tonight's charge for every checked-in stay (unique `(folioId, nightDate)` makes reruns safe)                                                                                                                                                                                                                                                  |
| `outbox`        | every minute                    | send `OutboxMessage` rows still unsent after 30 s; give up on them after 1 h; delete sent rows after 24 h (`FOR UPDATE SKIP LOCKED`, not an advisory lock; DEC-0039)                                                                                                                                                                               |
| `cleanup`       | daily                           | delete expired `IdempotencyKey` rows (`deleteExpired`; with Redis on, only requests Redis could not take, DEC-0038) and notifications dismissed over 7 days ago (built); drop expired sessions and verifications (not yet)                                                                                                                         |

Each job takes an advisory lock, so overlapping calls do nothing; `cleanup`'s is a transaction lock on `hashtext('flamingo:cron:cleanup')`. `/api/cron/{job}` answers 401 for a wrong token, 404 for an unknown job and 503 when `CRON_SECRET` is unset. If the client later wants durable multi-step workflows, Next's Workflow SDK with a Postgres "world" can replace these handlers without changing `core`.

## 7. Audit (`@waldo/audit`)

Generic, ported from maya-flix's `@etm/audit` (DEC-0027). `createAuditService({ transactionalSink, sink, buffer, redactKeys })` returns:

- `inTransaction(tx, entry)`: written in the business transaction, so a change and its entry are saved together or not at all. Every change of state uses it.
- `record(entry)`: written at once, or batched off the request path when `delivery: "buffered"`. Failed sign-ins and refused requests are buffered. The `/api` route calls `audit.flush()` in `after()`, because a serverless process may stop once the response is sent.
- Redaction replaces passwords, secrets, tokens and the app's keys (`AUDIT_REDACTED_KEYS`: ID and passport numbers) with `[REDACTED]` at any depth. `diffAuditValues(before, after)` lists field changes when reading.

Flamingo's vocabulary is `AUDIT_ACTIONS` and `AUDIT_ENTITY_TYPES` in `@waldo/contracts`; the Exceptions view filters on it. The Prisma sinks are `createAuditStore(db)` in `@waldo/db`, over the append-only `AuditEntry` (DEC-0018).

| Recorded by                    | Actions                                                                                                                                                                                                                                                                      | Delivery      |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `@waldo/auth` `onSignInFailed` | `auth.sign-in-failed` (email typed, never the password)                                                                                                                                                                                                                      | buffered      |
| The guard's `onDenied`         | `auth.denied` (permission, scope, module, reason, rule)                                                                                                                                                                                                                      | buffered      |
| EPIC-01 staff management       | `staff.created`, `staff.updated`, `staff.role-changed`, `staff.deactivated`, `staff.reactivated`, `staff.password-reset`                                                                                                                                                     | transactional |
| EPIC-03 service                | `round.rejected`, `bill.voided`, `adjustment.applied` (discounts and comps)                                                                                                                                                                                                  | transactional |
| EPIC-04 payments               | `payment.recorded`, `payment.manual`, `payment.refunded`                                                                                                                                                                                                                     | transactional |
| Lodging                        | `folio.posted`, `folio.reversed`                                                                                                                                                                                                                                             | transactional |
| EPIC-02 menu and venue         | `menu.price-changed`, `menu.sold-out`, `menu.recipe-changed`, `venue.tables-shared`                                                                                                                                                                                          | transactional |
| EPIC-02 menu catalog           | `menu.category-created`, `menu.category-updated`, `menu.categories-reordered`, `menu.item-created`, `menu.item-updated`, `menu.serve-added`, `menu.serve-renamed`, `menu.serves-reordered`, `menu.serve-retired`, `menu.item-hidden`, `menu.item-shown`, `menu.item-deleted` | transactional |
| EPIC-02 sections and tables    | `venue.section-created`, `-renamed`, `-removed`, `venue.sections-reordered`, `venue.table-created`, `-updated`, `-removed`, `venue.waiter-assigned`, `-unassigned`                                                                                                           | transactional |
| EPIC-05 lounge reservations    | `reservation.created`, `reservation.changed`, `reservation.seated`, `reservation.cancelled`, `reservation.no-show`, `reservation.left`, `settings.lounge-changed` (entity type `reservation`; a completed reservation is not audited, its bill's payment is)                 | transactional |
| EPIC-09 stock                  | `stock.wasted`                                                                                                                                                                                                                                                               | transactional |
| Feature flag admin             | `feature-flag.changed`                                                                                                                                                                                                                                                       | transactional |

A new audited action is added to `AUDIT_ACTIONS` in the change that first records it.

## 8. Env (`@waldo/env`)

All settings are read once, through `serverEnv()` (zod-validated). Nothing else reads `process.env`. The generic package holds only the helpers; Flamingo's schema is `apps/web/src/env-schema.ts`, which `next.config.ts` runs at start-up after layering the repository root's `.env` under the app's (template: `.env.example`):

`DATABASE_URL`, `DATABASE_POOL_MAX`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `REDIS_ENABLED` (default `false`; DEC-0037), `REDIS_URL?` (`redis://` or `rediss://`; read only when `REDIS_ENABLED` is true), `REALTIME_DRIVER` (`ably | redis-sse | memory`), `ABLY_API_KEY?`, `CHAPA_ENABLED` (default `false`) with `CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET` and `CHAPA_BASE_URL?`, `YAGOUTPAY_ENABLED` (default `false`) with `YAGOUTPAY_CLIENT_ID`, `YAGOUTPAY_CLIENT_SECRET`, `YAGOUTPAY_WEBHOOK_SECRET`, `YAGOUTPAY_SANDBOX` (required when on) and `YAGOUTPAY_SANDBOX_BASE_URL?`/`YAGOUTPAY_LIVE_BASE_URL?`, `PAYMENTS_SIMULATED_ENABLED` (default on outside production; DEC-0041), `CRON_SECRET?` (32 characters or more; without it every job answers 503), `FEATURE_FLAGS`, `LOG_LEVEL`, `REDIS_KEY_PREFIX` (default `flamingo`), `VENUE_TIME_ZONE` (default `Africa/Addis_Ababa`). Client: `NEXT_PUBLIC_APP_URL`.

`ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD` and `ADMIN_SEED_NAME?` are read only by `pnpm seed:admin` (`apps/web/scripts/seed-admin.mjs`), which checks them itself; the running app never sees the password.

Cross-field rules fail at start-up, for example `CHAPA_ENABLED=true` without its keys, `YAGOUTPAY_ENABLED=true` without `YAGOUTPAY_SANDBOX` or an https `BETTER_AUTH_URL`, `REALTIME_DRIVER=ably` without `ABLY_API_KEY`, `redis-sse` without `REDIS_ENABLED=true`, or `REDIS_ENABLED=true` without `REDIS_URL`. With `REDIS_ENABLED` off, `REDIS_URL` is ignored, even when it is set or malformed.

## 9. Feature flags (`@waldo/feature-flags`)

Generic, ported from maya-flix's `@etm/feature-flags` (DEC-0026).

- **Evaluation:** a disabled flag, or one outside its `startsAt`/`endsAt` window, answers its default; else a target for the user; else the first of the user's roles with a target; else the default.
- **Server:** `createFeatureFlagRuntime({ resolver, domain })` registers an OpenFeature provider over the app's resolver and returns a client. `createDefinitionResolver({ find, now })` evaluates stored definitions and answers the caller's default for a flag with none.
- **Browser:** `EffectiveFlagsWebProvider` (`./web`) answers from `GET /api/v1/feature-flags/effective` and reloads on `refresh()`. The staff app mounts it with `@openfeature/react-sdk` and reloads it after admin saves a flag (ARCH-007 §5).

In Flamingo, `FEATURE_FLAGS` in `@waldo/contracts` declares each flag and its default, and `FEATURE_FLAGS` in env turns defaults on per deployment. A row in `FeatureFlag` (with `FeatureFlagTarget` rows) set by admin wins. `apps/web/src/server/feature-flags.ts` builds the runtime. The guard puts the caller's flags on the principal, and a module whose flag is off for them is refused (ARCH-005 §1).

Admin changes a flag with `PUT /api/v1/feature-flags/{key}`, which replaces its settings and targets, checks the version (DEC-0020) and writes `feature-flag.changed` in the same transaction (`packages/core/src/settings`). `GET /api/v1/feature-flags` lists every flag for the admin screen.
