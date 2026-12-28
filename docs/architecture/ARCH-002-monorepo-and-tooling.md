---
id: ARCH-002
title: Monorepo, layers and tooling
status: draft
updated: 2026-12-27
---

# ARCH-002 · Monorepo, layers and tooling

How the repository is laid out, which package may import which, and the tools that enforce it. The decisions are DEC-0013, DEC-0022, DEC-0023 and DEC-0044.

## 1. Repository layout

```text
flamingo/
├── apps/
│   └── web/                    Next.js 16.5: staff app, public site, and the mount point for /api
├── packages/
│   ├── typescript-config/      base, nextjs and library tsconfigs
│   ├── env/                    validated env (t3 env-core + zod): server and client
│   ├── shared/                 money (santim), calendar dates per time zone, ids, Result
│   ├── contracts/              zod 4 schemas: request/response DTOs, error codes, realtime events
│   ├── capabilities/           modules, permissions and system roles; can(), screensFor()
│   ├── db/                     Prisma 7 schema, migrations, client, tx helpers, seeders
│   ├── auth/                   Better Auth config (server and client), account access, session authenticator
│   ├── authz/                  in-process access check and guard (no sidecar)
│   ├── audit/                  audit writer: transactional and buffered delivery, redaction, diff
│   ├── feature-flags/          flag evaluation, OpenFeature server and web providers
│   ├── redis/                  ioredis client, keys, rate limiter, cache, disabled driver
│   ├── realtime/               publish/subscribe port; ably, redis-sse and memory adapters
│   ├── payments/               provider port; chapa, yagout and simulated adapters
│   ├── core/                   domain modules (ARCH-003)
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

### 1.1 Package catalog and reuse source

| Package             | Purpose                                                                                                                                                                                                | Depends on                                                             | Reuse from                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `typescript-config` | Shared tsconfigs                                                                                                                                                                                       | none                                                                   | maya-flix, copy as is                                                         |
| `env`               | `serverEnv()` / `clientEnv()`; fails at start-up on a missing or malformed value                                                                                                                       | none                                                                   | maya-flix `@etm/env`, copy; drop `vite.ts`                                    |
| `shared`            | `Santim` type and helpers (`etb()`, `parseEtb()`, `splitEven()`, `percentOf()`), dates per time zone, `Clock`, `Result`, UUID v7                                                                       | none                                                                   | maya-flix `@etm/shared`, adapt                                                |
| `contracts`         | zod schemas for every API body and response, `ErrorCode`, realtime event union, pagination                                                                                                             | shared                                                                 | maya-flix pattern; new content                                                |
| `capabilities`      | `MODULES`, `PERMISSIONS`, `SYSTEM_ROLES`, the account rules; `can(actor, key)`, `screensFor(actor)`                                                                                                    | contracts, authz                                                       | maya-flix `@etm/capabilities`, extended with role grants (ARCH-005)           |
| `db`                | Prisma schema and migrations, `createDb()`, `withTx()`, `conditionalUpdate()`, seeders                                                                                                                 | shared                                                                 | new (Prisma). Conventions from adika-candle                                   |
| `auth`              | `createAuth()` (Better Auth + Prisma adapter + admin plugin), `createSessionAuthenticator()`                                                                                                           | authz (the Prisma client is passed in)                                 | maya-flix `@etm/auth` structure; adapter changed to Prisma                    |
| `authz`             | Access check (`createAccess`), `createGuard`, authentication and authorization errors; runs in-process (DEC-0028)                                                                                      | none                                                                   | new; replaces maya-flix's Cerbos sidecar (`@etm/cerbos`)                      |
| `audit`             | `createAuditService()` (`inTransaction`, buffered `record`), redaction, `diffAuditValues`; the app's vocabulary as type parameters                                                                     | none                                                                   | maya-flix `@etm/audit`, without read tracking, ancestry or archive (DEC-0027) |
| `feature-flags`     | `evaluateFeatureFlag`, `createDefinitionResolver`, OpenFeature server (`./server`) and web (`./web`) providers                                                                                         | none (OpenFeature SDKs)                                                | maya-flix `@etm/feature-flags` (DEC-0026)                                     |
| `redis`             | `createRedis()`, `createDisabledRedis()`, rate limiter, cache, key builder                                                                                                                             | none                                                                   | maya-flix `@etm/redis`, copy                                                  |
| `realtime`          | `RealtimePublisher`, `RealtimeSubscriber`, `EventCollector`, listen-only token issuing; memory and Ably adapters (topics are the app's: `@waldo/contracts`, and who hears them: `@waldo/capabilities`) | ably                                                                   | new port; the redis-sse adapter will reuse `@etm/sse`                         |
| `payments`          | `PaymentProvider` port: `createCharge`, `verify`, `parseWebhook`                                                                                                                                       | contracts                                                              | Chapa adapter ported from `@etm/chapa`                                        |
| `core`              | Business modules (ARCH-003)                                                                                                                                                                            | db, audit, capabilities, payments, realtime (ports), shared, contracts | new                                                                           |
| `api`               | Hono + `@hono/zod-openapi` routes, middleware, `spec:generate`                                                                                                                                         | core, auth, contracts, redis                                           | maya-flix API conventions (envelope, errors)                                  |
| `api-client`        | hey-api output: types, zod validators, SDK, TanStack Query options                                                                                                                                     | contracts                                                              | maya-flix `@etm/api-client`: `openapi-ts.config.ts` and `client.ts` copied    |
| `ui`                | Components, theme tokens, `Money`, `Kanban`, `FloorMap`, `RoomMap`, forms                                                                                                                              | shared                                                                 | maya-flix `@etm/ui`, a subset; the v2 prototype CSS becomes theme tokens      |
| `testing`           | Vitest setup, DB harness, factories, msw server, `renderWithProviders`                                                                                                                                 | db, auth                                                               | maya-flix `@etm/testing-web` plus a new DB harness                            |

Build mode: libraries build with `tsdown` to `dist/` (ESM + d.ts), as in maya-flix. `ui` and `testing` export source, since only the app and tests consume them. Turbopack transpiles workspace packages by itself, so no `transpilePackages` entry is needed. `@prisma/client` and `prisma` are already on Next's default `serverExternalPackages` list.

## 2. Layers and dependency rules

```mermaid
flowchart TB
  web["apps/web<br/>pages, layouts, client components"]
  api["packages/api<br/>HTTP: routing, auth middleware, (de)serialization"]
  core["packages/core<br/>services → domain, repositories"]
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

The arrows show allowed imports. `.dependency-cruiser.cjs` enforces them, with rules adapted from maya-flix's `ARCH-011`:

| Rule                             | From                                           | Forbidden to                                                                          |
| -------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| `no-circular`                    | anything                                       | a runtime cycle (type-only cycles are allowed)                                        |
| `packages-no-apps`               | `packages/`                                    | `apps/`                                                                               |
| `packages-no-next`               | `packages/` except `ui`                        | `next`, `next/*`                                                                      |
| `only-db-imports-prisma`         | anything except `packages/db`, `packages/auth` | `@prisma/*`, `packages/db/src/generated`                                              |
| `core-domain-pure`               | `packages/core/src/*/domain/`                  | db, redis, payments, realtime, auth, api, hono, `@prisma/*`, services or repositories |
| `core-services-db-types-only`    | `packages/core/src/*/services/`                | `@waldo/db` except type-only imports                                                  |
| `core-repositories-no-services`  | `packages/core/src/*/repositories/`            | any module's `services/`                                                              |
| `core-repositories-private`      | `packages/core/src/<m>/`                       | another module's `repositories/`                                                      |
| `core-repositories-only-in-core` | anything outside `packages/core`               | a core module's `repositories/`                                                       |
| `core-module-public-api`         | `packages/core/src/<m>/`                       | another module's internals; only its `index.ts`                                       |
| `api-module-isolation`           | `packages/api/src/modules/<m>/`                | another API module                                                                    |
| `api-platform-no-modules`        | `packages/api/src/platform/`                   | any API module                                                                        |
| `hono-only-in-api`               | anything except `packages/api`                 | `hono`, `@hono/*`                                                                     |
| `client-no-server`               | `apps/web/**/*.client.tsx`, `packages/ui`      | db, core, auth/server, redis, payments                                                |
| `web-feature-isolation`          | `apps/web/src/features/<f>/`                   | another feature; shared code goes to `src/shared/`                                    |
| `web-shared-no-features`         | `apps/web/src/shared/`                         | `apps/web/src/features/`                                                              |

`pnpm lint:depcruise` (`scripts/depcruise.mjs`, from maya-flix) runs these in CI: `apps/web` with its own tsconfig so `@/` aliases resolve, and the packages from their sources. `apps/web` never imports Hono: it mounts the fetch handler `@waldo/api` exports.

`pnpm lint:layers` (`scripts/layers/`, tested with `node:test`) makes the checks dependency-cruiser cannot: in a core module's `services/` it refuses a Prisma model call (`tx.<model>.<method>(…)`, with the model names read from the Prisma schema), a model delegate passed on (`conditionalUpdate(tx.<model>, …)`), `$queryRaw`, `$executeRaw`, their `Unsafe` forms and `$transaction`, and a value import from `@waldo/db`; services take `withTx` and `RECORD_CHANGED` from `packages/core/src/transaction.ts`. It also refuses a module with an `application/` or `infrastructure/` folder, or with no `services/`. The module shape is ARCH-003.

## 3. Tooling

The config files at the repository root are the source of truth; this section says why they look
the way they do.

### 3.1 Turborepo (`turbo.json`)

- `build`, `typecheck` and `test` depend on `^build`: libraries build with tsdown to `dist/`, and
  apps and tests import the built output.
- `@waldo/api#spec:generate` depends on the api's own build and writes `openapi.json`;
  `@waldo/api-client#codegen` depends on it. `pnpm api:contract` runs that chain.
- `dev` builds the packages once, then runs `next dev`. `PORT` is passed through.
- `@waldo/db#generate` (Prisma client into the git-ignored `src/generated/`) runs before the db
  package's `build`, `typecheck` and `test`.
- `test:e2e` depends on `^build` (the `@waldo/e2e` package lists `@waldo/web`), so the app is
  built before Playwright starts the standalone server.

### 3.2 oxlint (`.oxlintrc.json`)

Plugins: typescript, oxc, react, nextjs, import, jsx-a11y, vitest. `correctness` is an error and
`suspicious` a warning. Cycles are left to dependency-cruiser (`import/no-cycle` off), which
handles type-only edges correctly. Turned off as noise: `react/react-in-jsx-scope` (automatic JSX
runtime), `vitest/require-mock-type-parameters`, `vitest/require-to-throw-message`. Side-effect
imports are allowed for CSS and jest-dom. Scripts may use `console`.

### 3.3 oxfmt (`.oxfmtrc.json`): double quotes

printWidth 100, two spaces, semicolons, double quotes (JS and JSX), trailing commas. oxfmt reads
ignores from `ignorePatterns` in the config (not an ignore file): generated code,
`packages/api/openapi.json` (compared byte for byte by `spec:check`), `pnpm-lock.yaml`,
`openspec/**/*.md` (the OpenSpec CLI owns them), `.agents/` and `idea-board/`. Biome is removed.

### 3.4 syncpack (`.syncpackrc.json`)

Version groups: `@waldo/*` always `workspace:*`; one zod range everywhere (schemas from two zod
copies are not interchangeable); Prisma packages move as one; Better Auth packages move as one.
`pnpm-workspace.yaml` keeps the matching `overrides: { "zod@^4": "4.6.5" }` and `allowBuilds` for
`@prisma/engines`, `prisma`, `esbuild`, `msw` and `sharp`.

### 3.5 Root scripts

`dev`, `build`, `typecheck`, `test`, `test:e2e` (turbo); `lint` (`oxlint`), `format` / `format:check` (`oxfmt`), `lint:depcruise`, `lint:layers`, `syncpack:lint` / `syncpack:fix`, `db:generate` / `db:migrate` / `db:seed` / `seed:admin` (from task 1.2), `api:contract` / `api:contract:check`; `docs`, `docs:new`, `docs:index`, `docs:check`, `docs:graph`, `docs:next` (`scripts/docs`, Node) and `board` / `test:board` (`scripts/board`, Python standard library, ARCH-010). `test` runs turbo's tests, then `test:scripts` (`scripts/**/*.test.mjs`) and `test:board`.

### 3.6 CI

GitHub Actions (DEC-0033). `.github/workflows/checks.yml` holds the checks and is called by `ci.yml` on each pull request (and when its base branch changes) and by `preprod.yml` on each push to `main`. Nothing is deployed yet. Each job sets up through `.github/actions/setup-workspace`: pnpm from `packageManager`, Node 24, a `.env` from `.env.example` with a fresh `BETTER_AUTH_SECRET` and `REALTIME_DRIVER=memory`, and its own Turbo cache.

| Job                      | Runs                                                                                                                                               | Services                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Lint, typecheck and docs | format:check, lint, lint:depcruise, lint:layers, syncpack:lint, docs:check, typecheck, api:contract:check; each runs even when one before it fails | none                                   |
| Tests                    | `pnpm test`                                                                                                                                        | `postgres-test` on 5435                |
| End-to-end               | `pnpm test:e2e` with Playwright's Chromium; its report is kept 7 days when it fails                                                                | `postgres-test` on 5435, Redis on 6379 |
