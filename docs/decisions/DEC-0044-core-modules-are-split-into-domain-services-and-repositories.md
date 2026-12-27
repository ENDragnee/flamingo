---
id: DEC-0044
title: Core modules are split into domain, services and repositories, and the API into modules
status: accepted
date: 2026-12-27
decided-by: user ("organize the api into modules the current setup is getting too bloated. Also introduce separation between service and domain", 2026-12-27, choosing "Repositories, no interfaces")
epics: [EPIC-11]
answers: —
supersedes: [DEC-0024]
superseded-by: []
---

# DEC-0044 · Core modules are split into domain, services and repositories, and the API into modules

## Context

DEC-0024 let use cases call Prisma directly. By EPIC-04 a third of the use case files in `packages/core` mixed queries, rules and transaction control, and no module had the `infrastructure/` folder ARCH-003 describes. On the HTTP side, `packages/api` had one `ApiDeps` interface of every use case, a flat `routes/` folder and an `app.ts` that mounted each route group by hand, and `apps/web` wired all of it in one file. The user found the API too bloated and asked for modules and for services kept apart from the domain before EPIC-05 is built.

## Decision

Each module in `packages/core/src/<module>/` has three layers. `domain/` holds pure rules and imports no database, service or repository code. `services/` holds the use cases, `(ctx, …) → Result`: they decide what happens and own the transaction, and make no Prisma calls. `repositories/` holds the module's Prisma queries as plain exported functions taking the client or a transaction (`Db | Tx`), with no business rules and no interface over them. A module's repositories are private; other modules reach it through its `index.ts`.

The API is organised the same way: each module has `packages/api/src/modules/<module>/` with its routes, its own deps interface and `<module>Module(deps)`; `ApiDeps` keeps the platform's dependencies and gains `modules`, and the app wires each module in its own file. Ports stay where two adapters are real (payments, realtime, Redis, the clock), as DEC-0024 had it.

## Options considered

| Option                                     | For                                                                                     | Against                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Repositories, no interfaces (chosen)       | Queries in one place per module; services readable as rules; no pass-through interfaces | More files; a query used once still moves out of its use case |
| Repository interfaces with Prisma adapters | Services testable without a database                                                    | A second implementation nobody writes; the tests use Postgres |
| Use cases call Prisma (DEC-0024)           | Fewest files                                                                            | Rules, queries and transactions mixed; files keep growing     |

## Consequences

- The layer rules are enforced by `.dependency-cruiser.cjs` and by `pnpm lint:layers`, for modules already moved (EPIC-11/D6).
- The move changes no behaviour: the OpenAPI document and the tests stay as they are (EPIC-11/D7).
- ARCH-002 §2, ARCH-003 and ARCH-004 describe the new layout once the modules are moved (FEATURE-1106).
