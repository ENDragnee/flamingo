# Design

The decision is DEC-0044, which supersedes DEC-0024. This file holds how it is built: the layers, what goes where, the API's modules, the wiring files, the checks and the rule that nothing changes. ARCH-002 §2, ARCH-003 and ARCH-004 are corrected to match in FEATURE-1106.

### D1. Three layers in a core module

Each module in `packages/core/src/<module>/` has:

```text
packages/core/src/settings/
├── domain/          pure rules: totals, expected cash, a business day's date, target checks
│   ├── business-day.ts
│   ├── day-close.ts
│   └── feature-flags.ts
├── services/        the use cases, (ctx, …) → Result
│   ├── business-day.ts
│   ├── day-close.ts
│   └── feature-flags.ts
├── repositories/    the module's Prisma queries
│   ├── business-days.ts
│   ├── feature-flags.ts
│   └── open-bills.ts
└── index.ts         the module's public surface
```

- `domain/` holds rules that need no database: state machines, money math, checks on input. It imports `@waldo/contracts` and `@waldo/shared` (types and pure helpers) and nothing from `@waldo/db`, `services/` or `repositories/`. A module may have no `domain/` when it has no rule worth naming.
- `services/` holds the use cases, renamed from `application/` and keeping their signatures and doc comments. A service checks access, validates, calls the domain for the rules and the repositories for the data, owns the transaction (D3), writes the audit entry, adds the signals and clears caches. It makes no Prisma call. Mapping a row to its contract view (`dayView`) is a service's job: it is neither a rule nor a query.
- `index.ts` exports the services and the types other packages use, as today. Its exports keep their names, so `@waldo/core/<module>` does not change for its callers.

### D2. Repositories

- One file per aggregate or table group (`business-days.ts`, `feature-flags.ts`), holding plain exported functions whose first argument is the client or a transaction: `(db: Db | Tx, …)`, or `(tx: Tx, …)` when the query must run inside one. There is no repository interface and no class.
- A repository holds no business rule: what to refuse, and why, is the service's. It may hold what only the database knows: the `select` and its row type (`DAY_SELECT`, `DayRow`), a column default (`DEFAULT_TIME_ZONE`), a conditional write (`conditionalUpdate`), a lock (`SELECT … FOR UPDATE`), and recognising a Prisma error (`isSecondOpenDay`), so services never import `Prisma`.
- A query keeps its exact shape when it moves: the same `where`, `select`, `orderBy`, order of statements and transaction. Two queries that ran one after the other still do.
- A module's repositories are private. Another module reaches it through its `index.ts`, which may re-export a repository function as part of the module's surface (`settings` exports `openDayOf` for `service` and `billing`).
- A repository may read another module's tables when the use case did before (`settings` reads payments and open bills for the day close). Moving those reads behind the owning module's `index.ts` is not part of this epic.

### D3. Transactions in services

Services own the transaction, because what must be atomic is a rule of the use case. They take `withTx` and `RECORD_CHANGED` from `packages/core/src/transaction.ts`, the one place core's services reach `@waldo/db` at run time; everything else from `@waldo/db` (`conditionalUpdate`, `versionedUpdate`, `currentTx`, `Prisma`) is used in repositories. Services import `@waldo/db` for its types only (`Db`, `Tx`).

### D4. The API's modules

```text
packages/api/src/
├── app.ts               mounts health, then each module in MODULES order, then the platform apps
├── deps.ts              ApiDeps: the platform's deps, and modules: ApiModules
├── http.ts              route helpers every module shares: json, problem, body, idParam, unwrapped
├── errors.ts, middleware/
├── platform/            health, realtime, public, cron, webhooks (+ tests)
├── modules/
│   └── settings/
│       ├── deps.ts      SettingsModuleDeps: { featureFlags?: FeatureFlagDeps }
│       ├── index.ts     settingsModule(deps): the module's OpenAPIHono
│       └── routes/      feature-flags.ts (+ test)
└── routes/              the routes of modules not yet moved, until their lane moves them
```

- `ApiDeps` keeps the platform's dependencies at the top level (`clock`, `authHandler`, `guard`, `idempotency`, `realtime`, `webhooks`, `rateLimit`, `cron`) and gains `modules?: ApiModules`, one optional entry per module, each typed by that module's `deps.ts`. A module the app leaves out answers `unavailable`, as each group did.
- A module's deps interface is what its use cases were in `ApiDeps`, moved as they were. A module with one group has that group's interface (`modules.menu` is the menu's calls); one with several keeps each under its old name (`modules.staff.staff`, `modules.staff.roles`; `modules.settings.featureFlags`).
- The API modules are `settings`, `staff`, `menu`, `venue`, `service`, `billing`, `notifications` and `calls`. The last two are their own modules, though their use cases are in core's `staff` and `service`, because the OpenAPI document lists their paths after billing's and the document must not change (D7). `/day` stays in `service` and `/day/close`, `/days/{id}` and `/settings/payments` in `billing` for the same reason, calling core's `settings` and `billing` through their `index.ts`.
- `<module>Module(deps: ApiDeps)` returns the module's routes as one `OpenAPIHono`. It reads its own entry, `deps.modules?.<module>`, and the platform's `guard`, `idempotency` and `clock`. `app.ts` mounts the modules from its `MODULES` object, whose order is the OpenAPI document's; `satisfies Record<keyof ApiModules, …>` makes a module missing from it a type error. A new module goes at the end.
- A module imports `http.ts`, `errors.ts`, `deps.ts` and `middleware/`, never another module. `platform/` imports no module. `public.ts` reads the guest call from `deps.modules?.calls`.
- `@waldo/api` exports `ApiModules` and every module's deps types, so the app's wiring files are typed without importing the package's internals.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-1106:* every module is moved, so `packages/api/src/routes/` is gone and `platform/`'s rule names only `modules/`.

### D5. The app's wiring files

`apps/web/src/server/api/<module>.ts` builds one module's entry of `ApiModules` (`export const settings: SettingsModuleDeps = …`) from core's use cases and the app's contexts and caches; `platform.ts` builds the rest of `ApiDeps`. `apps/web/src/app/api/[[...route]]/route.ts` only spreads `platform` and lists the modules. `createCore()`'s listeners are created in `staff.ts`, the only module that runs them. A lane edits only its own wiring file.

### D6. How the layers are enforced

- `.dependency-cruiser.cjs` (`pnpm lint:depcruise`): `core-domain-pure` also forbids `services/` and `repositories/`; `core-services-db-types-only` lets `services/` import `@waldo/db` for types only; `core-repositories-no-services`; `core-repositories-private` (another module, through its `index.ts` only) and `core-repositories-only-in-core`; `api-module-isolation`; `api-platform-no-modules`. They name the new folders, so they hold for a module once it is moved and do not touch `application/`.
- `pnpm lint:layers` (`scripts/layers/`, tested with `node:test`) refuses, in a moved module's `services/`, a Prisma model call (`tx.<model>.<method>(…)`), a model delegate passed on (`conditionalUpdate(tx.<model>, …)`), `$queryRaw`, `$executeRaw`, their `Unsafe` forms and `$transaction`, and a value import from `@waldo/db`. The model names come from the Prisma schema. It also refuses a moved module that still has `application/` or `infrastructure/`.
- `NOT_YET_MOVED` in `scripts/layers/lint.mjs` lists the modules still in the old layout (`billing`, `menu`, `service`, `staff`, `venue`), which the checker skips; it fails when a listed module has no `application/` left, so a lane deletes its module from the list in the same change. It runs in CI next to `lint:depcruise` and before every commit (`AGENTS.md`).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-1106:* with every module moved, `NOT_YET_MOVED` is deleted: `pnpm lint:layers` checks every core module, and refuses one with `application/` or `infrastructure/` or without `services/`. `only-db-imports-prisma` and `core-domain-pure` no longer name `infrastructure/` or `application/`.

### D7. Nothing changes in behaviour

- `packages/api/openapi.json` stays byte for byte the same, so the generated client does not change; `pnpm api:contract:check` passes. Route groups keep their order (D4).
- Every use case keeps its signature, permission checks, queries, transaction, audit entries, signals, cache clearing and errors. Server tests pass unchanged; API route tests change only their imports and the shape of the fake deps they pass (`{ modules: { menu } }` for `{ menu }`).
- No migration, no new dependency and no new environment variable.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-1104 and FEATURE-1105 (PRs #78, #79):* two orders inside a use case moved with their queries, and neither is visible outside it: in `approveRound` a ticket's id is made after the counter upsert, and `receiveWebhook` hashes the body for the event key while building the insert. The OpenAPI document, the server tests and the e2e tests are unchanged.

### D8. Lanes

FEATURE-1101 is the base: these decisions, the checks, the API skeleton and `settings` moved as the pattern. The four lanes (FEATURE-1102 to 1105) each depend on it alone and move their modules in parallel, then FEATURE-1106 corrects the ARCH documents and runs every check. A lane edits only its own files: `packages/core/src/<module>/`, `packages/api/src/modules/<module>/`, its route files and their tests in `packages/api/src/routes/` (moved into its module, the old ones deleted), `apps/web/src/server/api/<module>.ts`, the import lines of tests that name its files, and its name in `NOT_YET_MOVED`. It does not edit `app.ts`, `deps.ts`, `http.ts`, `index.ts` or another module.
