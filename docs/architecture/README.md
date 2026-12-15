# Flamingo system architecture

Status: draft 1, 2026-12-15. Companion documents:

- [data-model.md](data-model.md): entities, state machines and invariants.
- [prisma/schema/](prisma/schema/): the draft Prisma 7 schema (39 models). It validates with `prisma validate`.
- [prisma/constraints.sql](prisma/constraints.sql): rules Prisma cannot express, such as partial unique indexes, exclusion constraints and append-only triggers.

The requirements are in `openspec/changes/*/specs`. Where this document changes an earlier decision in `openspec/changes/add-staff-access/design.md`, the change is listed in [§13](#13-changes-to-earlier-decisions).

## 1. Goals and constraints

| Need                                                                                       | Consequence                                                                                                                          |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| One venue: bar, lounge, kitchen and inn, with 7 staff roles on phones and tablets          | One deployable web app. A modular monolith, not services.                                                                            |
| Hosting not decided: a VPS, Ethiopian shared hosting (Yegara) or Vercel                    | No long-lived processes, no local file writes, all settings from env. Redis and the realtime transport sit behind adapters.          |
| Reuse modules from earlier projects (`etm/maya-flix`, `etm/core-platform`, `adika-candle`) | Same monorepo shape, tooling and package boundaries as maya-flix. Prisma 7 and Better Auth conventions come from adika-candle.       |
| A typed API client generated with hey-api                                                  | The HTTP API is described by OpenAPI, and the spec is generated from code (zod contracts).                                           |
| Money must be exact and auditable                                                          | Integer santim, Postgres transactions, append-only ledgers enforced by the database.                                                 |
| Screens update within 3 s, and two people can act on one record at once                    | A "something changed" signal followed by a refetch. Conditional writes, so the second action gets "This record was already handled". |

## 2. System context

```mermaid
flowchart LR
  subgraph Devices
    staff["Staff phones and tablets<br/>(waiter, bar, kitchen, cashier,<br/>front desk, housekeeping, admin)"]
    guest["Guests<br/>(public site, table QR)"]
  end

  subgraph Host["One deployable: apps/web (Next.js 16.5)"]
    rsc["Pages<br/>(React Server Components)"]
    api["/api/v1 (Hono, OpenAPI)"]
    authr["/api/auth (Better Auth)"]
    hooks["/api/webhooks, /api/cron"]
    core["@waldo/core<br/>(use cases and rules)"]
    rsc --> core
    api --> core
    hooks --> core
  end

  pg[("PostgreSQL 18")]
  redis[("Redis (optional)")]
  ably["Ably (or Redis SSE on a VPS)"]
  psp["Payment provider<br/>(Chapa or YaGout)"]
  cron["Scheduler<br/>(Vercel Cron, crontab, cPanel)"]

  staff -- "pages, hey-api client" --> Host
  guest -- "public pages, QR call" --> Host
  core --> pg
  core -.-> redis
  core -- "publish signal" --> ably
  ably -- "listen-only token" --> staff
  core -- "push charge, verify" --> psp
  psp -- webhook --> hooks
  cron -- "HTTPS + secret" --> hooks
```

## 3. Repository layout

```text
flamingo/
├── apps/
│   └── web/                    Next.js 16.5: staff app, public site, and the mount point for /api
├── packages/
│   ├── typescript-config/      base, nextjs and library tsconfigs
│   ├── env/                    validated env (t3 env-core + zod): server and client
│   ├── shared/                 money (santim), calendar dates per time zone, ids, Result
│   ├── contracts/              zod 4 schemas: request/response DTOs, error codes, realtime events
│   ├── capabilities/           operation catalog, role grants, feature flags
│   ├── db/                     Prisma 7 schema, migrations, client, tx helpers, seeders
│   ├── auth/                   Better Auth config (server and client), access control, getActor
│   ├── audit/                  audit(tx, entry), the action vocabulary
│   ├── redis/                  ioredis client, keys, rate limiter, cache, disabled driver
│   ├── realtime/               publish/subscribe port; ably, redis-sse and memory adapters
│   ├── payments/               provider port; chapa, yagout and simulated adapters
│   ├── core/                   domain modules (see §5)
│   ├── api/                    Hono app: routes per module, middleware, openapi.json
│   ├── api-client/             hey-api generated SDK + TanStack Query options
│   ├── ui/                     design system: shadcn on Base UI, theme, kanban, floor map
│   └── testing/                vitest setup, Postgres harness, factories, msw, render
├── tests/                      Playwright e2e (phone 375, tablet 768, desktop 1280)
├── docs/  openspec/  idea-board/
├── docker-compose.yml          postgres, postgres-test, redis (local dev and CI)
├── turbo.json  pnpm-workspace.yaml  .syncpackrc.json
└── .oxlintrc.json  .oxfmtrc.json  .dependency-cruiser.cjs
```

The package scope is `@waldo/*`. There is one app because the hosting rules favor one deployable. `packages/api` is a Hono app _factory_ with no `listen()`. If the API ever needs its own process (for example a mobile app on a separate host), a 20-line `apps/api` can serve the same factory with `@hono/node-server`, and no route code changes.

The `@waldo/*` scope is deliberately not the project's name: the packages are meant to be reused in other projects. Reusable packages take app-specific values (Redis key prefix, time zone, API title) as parameters and hold no Flamingo defaults.

### 3.1 Package catalog and reuse source

| Package             | Purpose                                                                                                            | Depends on                                                             | Reuse from                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `typescript-config` | Shared tsconfigs                                                                                                   | none                                                                   | maya-flix, copy as is                                                      |
| `env`               | `serverEnv()` / `clientEnv()`; fails at start-up on a missing or malformed value                                   | none                                                                   | maya-flix `@etm/env`, copy; drop `vite.ts`                                 |
| `shared`            | `Santim` type and helpers (`etb()`, `splitEven()`, `percentOf()`), dates per time zone, `Clock`, `Result`, UUID v7 | none                                                                   | maya-flix `@etm/shared`, adapt                                             |
| `contracts`         | zod schemas for every API body and response, `ErrorCode`, realtime event union, pagination                         | shared                                                                 | maya-flix pattern; new content                                             |
| `capabilities`      | `CAPABILITY_CATALOG`, `ROLE_GRANTS`, `can(role, key)`, navigation per role                                         | contracts                                                              | maya-flix `@etm/capabilities`, extended with role grants (§7)              |
| `db`                | Prisma schema and migrations, `createDb()`, `withTx()`, `conditionalUpdate()`, seeders                             | shared                                                                 | new (Prisma). Conventions from adika-candle                                |
| `auth`              | `createAuth()` (Better Auth + Prisma adapter + admin plugin), access control, `getActor(headers)`                  | db, capabilities, redis                                                | maya-flix `@etm/auth` structure; adapter changed to Prisma                 |
| `audit`             | `audit(tx, entry)`, `AUDIT_ACTIONS` vocabulary, redaction                                                          | db                                                                     | maya-flix `@etm/audit`, simplified (no archive or delivery)                |
| `redis`             | `createRedis()`, `createDisabledRedis()`, rate limiter, cache, key builder                                         | none                                                                   | maya-flix `@etm/redis`, copy                                               |
| `realtime`          | `RealtimePublisher`, `subscribe()`, topic rules, token issuing                                                     | contracts                                                              | new port; the redis-sse adapter reuses `@etm/sse`                          |
| `payments`          | `PaymentProvider` port: `createCharge`, `verify`, `parseWebhook`                                                   | contracts                                                              | Chapa adapter ported from `@etm/chapa`                                     |
| `core`              | Business modules (§5)                                                                                              | db, audit, capabilities, payments, realtime (ports), shared, contracts | new                                                                        |
| `api`               | Hono + `@hono/zod-openapi` routes, middleware, `spec:generate`                                                     | core, auth, contracts, redis                                           | maya-flix API conventions (envelope, errors)                               |
| `api-client`        | hey-api output: types, zod validators, SDK, TanStack Query options                                                 | contracts                                                              | maya-flix `@etm/api-client`: `openapi-ts.config.ts` and `client.ts` copied |
| `ui`                | Components, theme tokens, `Money`, `Kanban`, `FloorMap`, `RoomMap`, forms                                          | shared                                                                 | maya-flix `@etm/ui`, a subset; the v2 prototype CSS becomes theme tokens   |
| `testing`           | Vitest setup, DB harness, factories, msw server, `renderWithProviders`                                             | db, auth                                                               | maya-flix `@etm/testing-web` plus a new DB harness                         |

Build mode: libraries build with `tsdown` to `dist/` (ESM + d.ts), as in maya-flix. `ui` and `testing` export source, since only the app and tests consume them. Turbopack transpiles workspace packages by itself, so no `transpilePackages` entry is needed. `@prisma/client` and `prisma` are already on Next's default `serverExternalPackages` list.

## 4. Layers and dependency rules

```mermaid
flowchart TB
  web["apps/web<br/>pages, layouts, client components"]
  api["packages/api<br/>HTTP: routing, auth middleware, (de)serialization"]
  core["packages/core<br/>application → domain"]
  infra["db · redis · payments · realtime · audit"]
  base["contracts · capabilities · shared · env"]
  web --> api
  web --> core
  web --> uiN["ui · api-client"]
  api --> core
  core --> infra
  core --> base
  infra --> base
  uiN --> base
```

The arrows show allowed imports. `.dependency-cruiser.cjs` enforces them, with rules adapted from maya-flix ARCH-011:

| Rule                     | From                                                                                 | Forbidden to                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `no-circular`            | anything                                                                             | a runtime cycle (type-only cycles are allowed)                                       |
| `packages-no-apps`       | `packages/`                                                                          | `apps/`                                                                              |
| `packages-no-next`       | `packages/` except `ui`                                                              | `next`, `next/*`                                                                     |
| `only-db-imports-prisma` | anything except `packages/db`, `packages/core/src/*/infrastructure`, `packages/auth` | `@prisma/*`, `packages/db/src/generated`                                             |
| `core-domain-pure`       | `packages/core/src/*/domain/`                                                        | db, redis, payments, realtime, hono, `@prisma/*`, application or infrastructure code |
| `core-module-public-api` | `packages/core/src/<m>/`                                                             | another module's internals; only its `index.ts`                                      |
| `hono-only-in-api`       | anything except `packages/api`                                                       | `hono`, `@hono/*`                                                                    |
| `client-no-server`       | `apps/web/**/*.client.tsx`, `packages/ui`                                            | db, core, auth/server, redis, payments                                               |
| `web-feature-isolation`  | `apps/web/src/features/<f>/`                                                         | another feature; shared code goes to `src/shared/`                                   |
| `web-shared-no-features` | `apps/web/src/shared/`                                                               | `apps/web/src/features/`                                                             |

`pnpm lint:depcruise` (`scripts/depcruise.mjs`, from maya-flix) runs these in CI: `apps/web` with its own tsconfig so `@/` aliases resolve, and the packages from their sources. `apps/web` never imports Hono: it mounts the fetch handler `@waldo/api` exports.

## 5. Domain modules (`packages/core`)

| Module      | OpenSpec epic               | Owns (Prisma models)                                                      |
| ----------- | --------------------------- | ------------------------------------------------------------------------- |
| `staff`     | 1 add-staff-access          | User (via Better Auth admin API), Notification                            |
| `settings`  | 1, 4                        | VenueSettings, BusinessDay, DayMethodTotal                                |
| `menu`      | 2 add-menu-and-venue        | MenuCategory, MenuItem, MenuServe, ServeComponent                         |
| `venue`     | 2                           | Section, DiningTable                                                      |
| `service`   | 3 add-table-service         | Bill, Round, RoundItem, Ticket, TicketCounter, TableCall                  |
| `billing`   | 4 add-bill-payment          | Adjustment, BillPart, BillPartLine, Payment, GatewayCharge, GatewayEvent  |
| `lounge`    | 5 add-lounge-reservations   | Reservation                                                               |
| `inn`       | 6 add-inn-stays             | RoomType, Room, RoomStatusLog, Guest, Booking, RoomMove, Folio, FolioLine |
| `stock`     | v2 prototype; needs an epic | StockItem, StockMovement                                                  |
| `requests`  | 8 add-public-site           | BookingRequest                                                            |
| `reporting` | 7 add-reporting             | read-only queries over all of the above                                   |

Each module has the same shape:

```text
packages/core/src/service/
├── domain/            pure TypeScript: state machines, money math, rules. Unit-tested without a DB.
│   ├── round.ts         canSend(), canApprove(), splitByStation()
│   └── ticket.ts        transitions + "late after N minutes"
├── application/       use cases: (ctx, input) → Result<output, DomainError>
│   ├── approve-round.ts
│   └── queries.ts       read models for boards and lists
├── infrastructure/    Prisma queries for this module only
└── index.ts           public surface: use cases, queries, types
```

`ctx` carries everything a use case may touch. Nothing reads globals or env:

```ts
type Ctx = {
  actor: Actor; // { id, role, name } from the session; "system" for cron
  db: Db; // Prisma client, or the transaction client inside withTx
  clock: Clock; // now(), businessDate(); fixed in tests
  events: EventCollector; // realtime signals, published after commit
  payments: PaymentProvider;
  limiter: RateLimiter;
  requestId: string;
};
```

A module calls another module only through its `index.ts`. For example, `billing` closes a bill via `service.closeBill(ctx, …)` and posts a room charge via `inn.postRoomCharge(ctx, …)`, inside the same transaction client.

## 6. Request flows

### 6.1 Writes: one API, one path

Every state change goes through `/api/v1`. That gives one place for validation, authorization, idempotency, audit and the realtime signal, and one surface the hey-api client, e2e tests and any future mobile app all share. Server Actions are not used for domain writes.

```mermaid
sequenceDiagram
  autonumber
  participant C as Cashier tablet
  participant H as Hono /api/v1
  participant U as core.service.approveRound
  participant DB as Postgres
  participant RT as Realtime

  C->>H: POST /rounds/{id}/approve (Idempotency-Key, cookie)
  H->>H: requestId → session (Better Auth) → rate limit → idempotency check
  H->>U: ctx + validated input (zod, from contracts)
  U->>U: can(actor, "round.approve")
  U->>DB: BEGIN
  U->>DB: UPDATE Round SET status='approved' WHERE id=$1 AND status='pending'
  alt 0 rows
    U-->>H: Conflict("record_changed")
  else 1 row
    U->>DB: next ticket numbers, INSERT Ticket per station, link RoundItems
    U->>DB: INSERT AuditEntry (same tx)
    U->>DB: COMMIT
    U-->>H: ok + events [round.changed, ticket.created(bar), ticket.created(kitchen)]
  end
  H-->>C: 200 envelope (or 409 problem)
  H-)RT: after(): publish("bar", "kitchen", "floor", "cashier")
  RT-)C: other screens get a signal and refetch
```

- **Authorization** happens inside the use case (`can(actor, key)` plus row rules such as "only the bill's owner sends a round"). Pages, API routes, webhooks and cron all go through it, so none can skip it.
- **Conflicts** use conditional updates on status, or `version` for whole-record edits (`db.conditionalUpdate()`), as in design D7.
- **Idempotency**: mutating requests from phones send an `Idempotency-Key`. The API stores the response for 24 h in Redis and replays it on a retry over flaky Wi-Fi. Without Redis, the DB constraints (one pending charge, one open bill and so on) still stop doubles.
- **Signals** go out with Next's `after()` once the transaction commits. `after()` is best-effort, which is acceptable here: a lost signal is covered by the refetch on reconnect and a 60 s safety refetch on live screens. Payments never depend on `after()`.

### 6.2 Reads

- **Server Components** call `core` queries directly, with `ctx.actor` from `getActor()` (Better Auth session, deduplicated per request with React `cache`). There is no HTTP hop to itself. Following the Cache Components rule, session reads sit inside `<Suspense>`.
- **Live boards** (cashier queue, bar and kitchen kanban, table board, room board) are client components. They use hey-api's TanStack Query options (`listTicketsOptions({ query: { station: "bar" } })`) and invalidate those queries when a realtime signal arrives.
- **Public pages** (menu, table QR page) use cached core queries (`use cache` with a `menu` tag, revalidated on menu writes). They never expose staff or guest data (separate `public*` contracts).

### 6.3 API surface

| Mount                               | Who             | Notes                                                                                    |
| ----------------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `/api/auth/*`                       | everyone        | Better Auth handler. Sign-up disabled; admin plugin.                                     |
| `/api/v1/*`                         | signed-in staff | Domain API. OpenAPI 3.1 at `/api/v1/openapi.json`; Scalar docs in dev only.              |
| `/api/public/*`                     | guests          | Menu, `POST /tables/{qrCode}/call`, booking requests. Rate-limited per IP and per phone. |
| `/api/realtime/token`               | signed-in staff | Listen-only Ably token for the role's topics.                                            |
| `/api/webhooks/payments/{provider}` | provider        | Signature check, store GatewayEvent, settle the charge.                                  |
| `/api/cron/{job}`                   | scheduler       | `Authorization: Bearer $CRON_SECRET`. Each job is idempotent.                            |

Next mounts it all with one optional catch-all route, `apps/web/src/app/api/[[...route]]/route.ts`, which exports `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE` as the fetch handler from `createApiHandler()` in `@waldo/api`.

### 6.4 Contract pipeline (hey-api)

```mermaid
flowchart LR
  contracts["@waldo/contracts<br/>zod schemas"] --> routes["@waldo/api<br/>createRoute({ request, responses })"]
  routes -- "spec:generate" --> spec["packages/api/openapi.json<br/>(committed)"]
  spec -- "openapi-ts" --> client["@waldo/api-client<br/>src/generated: types, zod, sdk, react-query"]
  client --> web["apps/web client components"]
  client --> e2e["tests/ (API setup in e2e)"]
```

- `openapi-ts.config.ts` uses the maya-flix plugin list: `@hey-api/client-fetch` (`throwOnError: true`), `@hey-api/typescript`, `zod`, `@hey-api/sdk`, `@tanstack/react-query`.
- `pnpm api:contract` regenerates both files. CI runs `pnpm api:contract:check`, which fails when `openapi.json` or the generated client is stale.
- Response envelope and errors follow maya-flix: `{ data }` on success, and `{ error: { code, message, details? } }` with codes from `contracts/errors.ts` (`validation`, `unauthenticated`, `forbidden`, `not_found`, `record_changed`, `charge_pending`, `rate_limited`, …).

## 7. Authorization: roles and capabilities

maya-flix kept capabilities (what exists and is rolled out) apart from permissions. Flamingo has 7 fixed roles and one venue, so `@waldo/capabilities` holds both. It is the single map that design D3 asked for:

```ts
export const CAPABILITY_CATALOG = [
  { key: "round.send",      module: "service", name: "Send a round to the cashier" },
  { key: "round.approve",   module: "service", name: "Approve or reject rounds", screen: "/cashier" },
  { key: "ticket.advance",  module: "service", name: "Move station tickets",      screen: "/station" },
  { key: "menu.mark-sold-out", module: "menu", name: "Mark items sold out" },
  { key: "stock.receive",   module: "stock",   name: "Receive stock", flag: "stock" },
  // …
] as const satisfies readonly CapabilityDefinition[];

export const ROLE_GRANTS = {
  admin:        ["*"],
  waiter:       ["bill.open", "round.send", "ticket.serve", "payment.take", "call.attend", …],
  bartender:    ["bill.open-tab", "round.send", "ticket.advance:bar", "menu.mark-sold-out", …],
  cashier:      ["round.approve", "payment.take", "day.close", "menu.mark-sold-out", …],
  kitchen:      ["ticket.advance:kitchen", "menu.mark-sold-out", "stock.view:kitchen"],
  front_desk:   ["booking.manage", "folio.post", "reservation.manage", "request.decide", …],
  housekeeping: ["room.status"],
} satisfies Record<StaffRole, readonly GrantKey[]>;
```

- `packages/auth/access.ts` builds Better Auth's `createAccessControl` statements and roles from `ROLE_GRANTS`, so the admin plugin and the app cannot disagree.
- Navigation draws each role's screens from the capabilities that carry a `screen`.
- Rules about specific records stay in `core/*/domain`, for example: an owner-only edit, a waiter may open a bill only on their own or an unassigned table, a discount above the limit needs approval.
- Feature flags (`flag: "stock"`, `"mpesa"`) come from `FEATURE_FLAGS` in env. A capability whose flag is off is hidden and refused.

## 8. Cross-cutting services

### 8.1 Database (`@waldo/db`)

- Prisma 7 with the `prisma-client` generator (ESM, output in `src/generated/prisma`) and `@prisma/adapter-pg` over a `pg` pool. No Rust query engine, so the build stays small for shared hosting.
- Multi-file schema in `prisma/schema/`. Hand-written SQL (constraints, triggers) goes into migrations made with `--create-only`.
- Two database roles: `flamingo_owner` runs migrations, and `flamingo_app` is used at runtime with `UPDATE`/`DELETE` revoked on append-only tables.
- Helpers: `withTx(db, fn)` (interactive transaction, serializable only where a use case asks for it), `conditionalUpdate()`, `lockRow(tx, table, id)` (`SELECT … FOR UPDATE` through `$queryRaw`, used for per-room-type availability), and `advisoryLock(tx, key)` for cron jobs.
- Seeders: `pnpm db:seed` (demo venue from the v2 prototype: 15 tables, 22 rooms, full menu) and `pnpm seed:admin` (first admin from env, `mustChangePassword`).

### 8.2 Auth (`@waldo/auth`)

Design D2 is unchanged except for the adapter: `prismaAdapter(db, { provider: "postgresql" })`. Also:

- `advanced.database.generateId` set to UUID, so auth ids match the `@db.Uuid` columns (check the option name against the pinned version, task 2.1).
- `secondaryStorage` → Redis when enabled, for rate-limit counters only. The cookie cache stays off, and sessions are read from Postgres so a ban takes effect on the next request.
- Exports: `./server` (`createAuth`, `getActor`), `./client` (`createAuthClient` with `adminClient`), `./access`.
- `nextCookies()` is added in `apps/web`, not in the package, because packages do not import Next.

### 8.3 Realtime (`@waldo/realtime`)

- Port: `publish(topic, event)` on the server and `subscribe(topics, onEvent, onState)` in the browser. Events are signals only: `{ type: "ticket.changed", id, at }` (contract union in `contracts/realtime`).
- Topics: `floor`, `cashier`, `bar`, `kitchen`, `frontdesk`, `housekeeping`, `admin`, and `user:{id}` for personal notifications. `capabilities` decides which topics each role may join, and the token endpoint grants only those.
- Adapters: `ably` (default on every host), `redis-sse` (VPS without Ably: Redis pub/sub fanned out through a Route Handler stream, reusing `@etm/sse` framing), and `memory` (unit and integration tests).
- Client: `useLive(topics, invalidate)` in `apps/web/src/shared/realtime`. It shows the offline notice on disconnect and refetches once on reconnect.

### 8.4 Redis (`@waldo/redis`), optional

Redis is never the source of truth. With `REDIS_URL` unset, `createDisabledRedis()` returns in-memory fallbacks, which are correct on a single instance.

| Use                                                             | Key space            | Without Redis                          |
| --------------------------------------------------------------- | -------------------- | -------------------------------------- |
| Sign-in and API rate limits                                     | `rl:*`               | in-memory window (single instance)     |
| Public form limits (per IP; the per-phone limit is in Postgres) | `rl:public:*`        | in-memory                              |
| Idempotency replay (24 h)                                       | `idem:{actor}:{key}` | off; DB constraints still stop doubles |
| Public menu cache                                               | `cache:menu`         | Next `use cache` only                  |
| Realtime fan-out (redis-sse adapter)                            | `rt:*` channels      | use Ably                               |

Cron locks use Postgres advisory locks rather than Redis, so jobs are safe on hosts without Redis.

### 8.5 Payments (`@waldo/payments`)

```mermaid
sequenceDiagram
  autonumber
  participant W as Waiter phone
  participant API as /api/v1
  participant B as core.billing
  participant P as Provider (Chapa / YaGout)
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
- `simulated` adapter for dev, demos and e2e. It reproduces the v2 prototype flows: a 90 s prompt, wrong PIN, low balance, guest cancels, timeout, gateway down.
- Card goes through the POS: `entry = pos` with a required approval reference. If YaGout POS turns out to be integrated (OPEN-6b), it becomes another adapter method.

### 8.6 Background jobs

No workers. Each job is an idempotent Route Handler that a scheduler calls (Vercel Cron, a crontab line with `curl` on a VPS, or a cPanel cron on shared hosting):

| Job             | Schedule                        | Does                                                                                              |
| --------------- | ------------------------------- | ------------------------------------------------------------------------------------------------- |
| `charges-sweep` | every minute                    | verify pending charges with no news for 20 s; expire them past `expiresAt`                        |
| `night-audit`   | daily, 1 h after check-out time | post tonight's charge for every checked-in stay (unique `(folioId, nightDate)` makes reruns safe) |
| `cleanup`       | daily                           | drop expired sessions and verifications; prune idempotency keys                                   |

Each job takes an advisory lock, so overlapping calls do nothing. If the client later wants durable multi-step workflows, Next's Workflow SDK with a Postgres "world" can replace these handlers without changing `core`.

### 8.7 Audit (`@waldo/audit`)

`audit(tx, { action, entity, before, after, reason })` writes into the same transaction. The action vocabulary (`staff.created`, `round.rejected`, `bill.voided`, `adjustment.applied`, `payment.recorded`, `payment.manual`, `folio.posted`, `folio.reversed`, `menu.price-changed`, `stock.wasted`, `auth.sign-in-failed`, …) lives in the package. The reporting "Exceptions" view filters on it. Redaction drops password and ID-number fields before `before`/`after` are stored.

### 8.8 Env (`@waldo/env`)

All settings are read once, through `serverEnv()` (zod-validated). Nothing else reads `process.env`. The generic package holds only the helpers; Flamingo's schema is `apps/web/src/env-schema.ts`, which `next.config.ts` runs at start-up after layering the repository root's `.env` under the app's (template: `.env.example`):

`DATABASE_URL`, `DATABASE_POOL_MAX`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `REDIS_URL?`, `REALTIME_DRIVER` (`ably | redis-sse | memory`), `ABLY_API_KEY?`, `PAYMENT_PROVIDER` (`chapa | yagout | simulated`), `CHAPA_SECRET_KEY?`, `CHAPA_WEBHOOK_SECRET?`, `CRON_SECRET`, `FEATURE_FLAGS`, `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, `LOG_LEVEL`, `REDIS_KEY_PREFIX` (default `flamingo`), `VENUE_TIME_ZONE` (default `Africa/Addis_Ababa`). Client: `NEXT_PUBLIC_APP_URL`.

Cross-field rules fail at start-up, for example `REALTIME_DRIVER=ably` without `ABLY_API_KEY`, or `redis-sse` without `REDIS_URL`.

## 9. The web app (`apps/web`)

```text
apps/web/src/
├── app/
│   ├── (public)/            /, /menu, /t/[qrCode], /request/room, /request/lounge
│   ├── (auth)/              /sign-in, /change-password
│   ├── (staff)/             layout: role nav from capabilities, inside <Suspense>
│   │   ├── floor/           waiter: table board, bill, tabs, calls
│   │   ├── station/[station]/ bar and kitchen kanban
│   │   ├── cashier/         approval queue, payments, day close
│   │   ├── rooms/  bookings/  housekeeping/
│   │   └── admin/           today, approvals, menu, stock, staff, reports, audit
│   └── api/[[...route]]/route.ts   createApiHandler() from @waldo/api
├── features/<feature>/      components, hooks, view models (isolated slices)
├── shared/                  api-client setup, realtime hook, query client, layout bits
└── proxy.ts                 cookie-presence redirect only (D3)
```

Screen widths follow `openspec/config.yaml`: waiter screens are checked at 375 px, station screens at 768 px.

## 10. Testing (`@waldo/testing`, `tests/`)

| Level         | Tool                           | Where                                  | Covers                                                                                                                                          |
| ------------- | ------------------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain unit   | Vitest                         | `packages/core/src/*/domain/*.test.ts` | splits (333.34 / 333.33 / 333.33), discount clamping, state machines, availability math                                                         |
| Use case + DB | Vitest + real Postgres         | `packages/core/tests/`                 | conflicts, constraints, audit rows, append-only triggers. Each worker gets a DB cloned from a migrated template (`CREATE DATABASE … TEMPLATE`). |
| API           | Vitest, Hono `app.request()`   | `packages/api/tests/`                  | auth, role refusals, envelope, idempotency, webhook signature                                                                                   |
| Contract      | `api:contract:check`           | CI                                     | spec and client not stale                                                                                                                       |
| Component     | Vitest + Testing Library + msw | `apps/web`, `packages/ui`              | forms and boards against mocked API                                                                                                             |
| E2E           | Playwright                     | `tests/`                               | real flows on phone/tablet/desktop projects, `simulated` payments, `redis-sse` realtime with two browser contexts                               |

`@waldo/testing` exports `./setup`, `./db` (harness), `./factories` (faker-based builders per model), `./msw` and `./render`.

## 11. Tooling

The config files at the repository root are the source of truth; this section says why they look
the way they do.

### 11.1 Turborepo (`turbo.json`)

- `build`, `typecheck` and `test` depend on `^build`: libraries build with tsdown to `dist/`, and
  apps and tests import the built output.
- `@waldo/api#spec:generate` depends on the api's own build and writes `openapi.json`;
  `@waldo/api-client#codegen` depends on it. `pnpm api:contract` runs that chain.
- `dev` builds the packages once, then runs `next dev`. `PORT` is passed through.
- `@waldo/db#generate` (Prisma client into the git-ignored `src/generated/`) runs before the db
  package's `build`, `typecheck` and `test`.
- `test:e2e` depends on `^build` (the `@waldo/e2e` package lists `@waldo/web`), so the app is
  built before Playwright starts `next start`.

### 11.2 oxlint (`.oxlintrc.json`)

Plugins: typescript, oxc, react, nextjs, import, jsx-a11y, vitest. `correctness` is an error and
`suspicious` a warning. Cycles are left to dependency-cruiser (`import/no-cycle` off), which
handles type-only edges correctly. Turned off as noise: `react/react-in-jsx-scope` (automatic JSX
runtime), `vitest/require-mock-type-parameters`, `vitest/require-to-throw-message`. Side-effect
imports are allowed for CSS and jest-dom. Scripts may use `console`.

### 11.3 oxfmt (`.oxfmtrc.json`): double quotes

printWidth 100, two spaces, semicolons, double quotes (JS and JSX), trailing commas. oxfmt reads
ignores from `ignorePatterns` in the config (not an ignore file): generated code,
`packages/api/openapi.json` (compared byte for byte by `spec:check`), `pnpm-lock.yaml`,
`openspec/**/*.md` (the OpenSpec CLI owns them), `.agents/` and `idea-board/`. Biome is removed.

### 11.4 syncpack (`.syncpackrc.json`)

Version groups: `@waldo/*` always `workspace:*`; one zod range everywhere (schemas from two zod
copies are not interchangeable); Prisma packages move as one; Better Auth packages move as one.
`pnpm-workspace.yaml` keeps the matching `overrides: { "zod@^4": "4.6.5" }` and `allowBuilds` for
`@prisma/engines`, `prisma`, `esbuild`, `msw` and `sharp`.

### 11.5 Root scripts

`dev`, `build`, `typecheck`, `test`, `test:e2e` (turbo); `lint` (`oxlint`), `format` / `format:check` (`oxfmt`), `lint:depcruise`, `syncpack:lint` / `syncpack:fix`, `db:generate` / `db:migrate` / `db:seed` / `seed:admin` (from task 1.2), `api:contract` / `api:contract:check`. CI runs format:check, lint, lint:depcruise, syncpack:lint, typecheck, test, api:contract:check and test:e2e.

## 12. Deployment matrix

|          | VPS                              | Shared hosting (Yegara)                                      | Vercel                                           |
| -------- | -------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ |
| App      | `output: "standalone"` in Docker | standalone Node build                                        | native                                           |
| Postgres | container                        | managed (Neon, Supabase), latency from Ethiopia to be tested | Neon or Supabase pooled URL                      |
| Redis    | container                        | none, or Upstash                                             | Upstash                                          |
| Realtime | Ably, or `redis-sse`             | Ably                                                         | Ably                                             |
| Cron     | crontab + curl                   | cPanel cron + curl                                           | `vercel.json` crons (per-minute sweep needs Pro) |

Each host needs only a different `.env`. Nothing in `core` knows which host it is on.

## 13. Changes to earlier decisions

| Earlier (add-staff-access/design.md)                 | Now                                                                                                                          | Why                                                                                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| D1: Drizzle ORM                                      | Prisma 7 (`prisma-client` generator, `adapter-pg`)                                                                           | User decision 2026-12-15. Same as the user's Prisma projects. Prisma 7 removed the Rust engine, which answers D1's main objection. |
| Single Next app, `src/server/*`                      | pnpm + Turborepo monorepo, `@waldo/*` packages                                                                               | Reuse modules across projects; enforce boundaries.                                                                                 |
| D3: Server Actions + DAL in `src/server/auth/dal.ts` | Writes go through `/api/v1` (Hono, OpenAPI, hey-api); `getActor` in `@waldo/auth`; capability checks inside `core` use cases | One API surface for the generated client, tests and a future mobile app; authorization that cannot be bypassed.                    |
| D3: `permissions.ts`                                 | `@waldo/capabilities` (`CAPABILITY_CATALOG` + `ROLE_GRANTS`)                                                                 | Same single source, in a package both server and client import.                                                                    |
| D5: audit table and trigger                          | Unchanged, generalized: the same trigger also guards FolioLine, StockMovement and RoomStatusLog                              | Folio corrections and stock must be append-only too.                                                                               |
| D6: Ably                                             | Ably is the default adapter; `redis-sse` added as the VPS alternative                                                        | Redis is now in the stack.                                                                                                         |
| Biome                                                | oxlint + oxfmt (double quotes), dependency-cruiser, syncpack                                                                 | User's tooling choice, as in maya-flix.                                                                                            |

## 14. Open questions

- **Stock and recipes** (v2 prototype: measured pours, keg loss, kitchen ingredients, auto sold-out) have no OpenSpec epic. Proposed: `add-stock` after epic 3. The schema already has StockItem, StockMovement and ServeComponent.
- **M-Pesa** appears in the v2 prototype but not in `openspec/config.yaml`'s payment methods. It is in the `PaymentMethod` enum behind the `mpesa` flag. Confirm.
- **Deposits on website room requests** (v2 prototype) conflict with OPEN-2 ("request form, front desk confirms by phone"). Not modelled yet. Confirm.
- **Refunds** (OPEN-6c): Payment has no refund path yet. Likely a `Refund` model linked to Payment and GatewayCharge.
- **"Waiters on shift"** for routing guest calls: modelled as "signed in" (live sessions). A shift table is needed only if rosters matter.
- **Copy or share reused packages?** This design copies maya-flix packages into `@waldo/*`. Publishing them from a shared `@etm` registry would avoid drift but couples release cycles.
