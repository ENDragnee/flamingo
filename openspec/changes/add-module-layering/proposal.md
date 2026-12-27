# Proposal

## Why

Use cases in `packages/core` call Prisma directly (DEC-0024), so a third of them mix queries, rules and transaction control in one file. `packages/api` has one `ApiDeps` interface of every use case, a flat `routes/` folder and an `app.ts` that mounts each group by hand, and `apps/web` wires all of it in one file. The user found the API too bloated and asked for modules and for services kept apart from the domain before EPIC-05 adds the lounge (DEC-0044).

## What Changes

- Each core module has `domain/` (pure rules), `services/` (the use cases, renamed from `application/`, with no Prisma calls) and `repositories/` (the module's Prisma queries as plain functions, private to the module).
- The API has one folder per module under `packages/api/src/modules/`, with its routes, its deps interface and `<module>Module(deps)`; `ApiDeps` keeps the platform's dependencies and gains `modules`. Health, realtime, public, cron and webhooks move to `packages/api/src/platform/`.
- The app wires each module in `apps/web/src/server/api/<module>.ts`; the catch-all route only puts them together.
- `.dependency-cruiser.cjs` and a new `pnpm lint:layers` enforce the layers for every module already moved.
- Nothing changes in behaviour: the OpenAPI document is byte for byte the same and the tests pass with at most their imports and fake deps changed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None: the work changes how the code is laid out, not what any capability does, so it has no spec deltas.

## Depends On

- `add-bill-payment`
