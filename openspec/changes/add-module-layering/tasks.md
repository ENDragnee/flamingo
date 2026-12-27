# Tasks

## 1. FEATURE-1101 · Base (module layering)

- [x] 1.1 [shared] Write DEC-0044, superseding DEC-0024, and this change (design.md D1 to D8); verify `pnpm docs:check` passes
- [x] 1.2 [backend] Add the layer rules to `.dependency-cruiser.cjs` and `pnpm lint:layers` with its `NOT_YET_MOVED` list, in CI and `AGENTS.md` (D6); verify with `pnpm test:scripts`, and that a planted Prisma call in a service, a runtime `@waldo/db` import in a service, a domain import of a repository, a cross-module repository import and a cross-module API import each fail
- [x] 1.3 [backend] Split `ApiDeps` into the platform's deps and `modules`, one `deps.ts` and `index.ts` per API module, `MODULES` in `app.ts`, the shared route helpers in `http.ts` and the platform routes in `platform/` (D4); verify `pnpm api:contract:check` and the `@waldo/api` tests pass
- [x] 1.4 [backend] Move the app's wiring to `apps/web/src/server/api/<module>.ts` and `platform.ts` (D5); verify `pnpm typecheck`
- [x] 1.5 [backend] Move core `settings` to `domain/`, `services/` and `repositories/`, with `transaction.ts` (D1 to D3), and its API module's routes into `modules/settings/routes/`; verify `pnpm lint:layers` and the access, access-cache, day-close, service-bills, billing-payments and calls-guest server tests, with Redis off and with `TEST_REDIS_URL`

## 2. FEATURE-1102 · staff module

Depends on: FEATURE-1101.

- [x] 2.1 [backend] Move core `staff` (accounts, roles, notifications, waiter-role listeners) to `domain/`, `services/` and `repositories/`, and delete `staff` from `NOT_YET_MOVED` (D1 to D3, D8); verify `pnpm lint:layers`, `pnpm lint:depcruise` and the staff, roles, sign-in, access, notifications and venue-waiter-role server tests
- [x] 2.2 [backend] Move the `staff` and `notifications` API modules' routes and tests into `modules/staff/routes/` and `modules/notifications/routes/`, and finish their wiring files (D4, D5); verify `pnpm api:contract:check` and the `@waldo/api` tests pass

## 3. FEATURE-1103 · menu and venue modules

Depends on: FEATURE-1101.

- [x] 3.1 [backend] Move core `menu` and `venue` to `domain/`, `services/` and `repositories/`, and delete both from `NOT_YET_MOVED` (D1 to D3, D8); verify `pnpm lint:layers`, `pnpm lint:depcruise` and the menu and venue server tests
- [x] 3.2 [backend] Move the `menu` and `venue` API modules' routes and tests into their `modules/<module>/routes/`, and finish their wiring files (D4, D5); verify `pnpm api:contract:check` and the `@waldo/api` tests pass

## 4. FEATURE-1104 · service module

Depends on: FEATURE-1101.

- [x] 4.1 [backend] Move core `service` (bills, rounds, approval, tickets, floor, calls, closing) to `domain/`, `services/` and `repositories/`, and delete `service` from `NOT_YET_MOVED` (D1 to D3, D8); verify `pnpm lint:layers`, `pnpm lint:depcruise` and the service and calls server tests
- [x] 4.2 [backend] Move the `service` and `calls` API modules' routes and tests into their `modules/<module>/routes/`, and finish their wiring files (D4, D5); verify `pnpm api:contract:check` and the `@waldo/api` tests pass

## 5. FEATURE-1105 · billing module

Depends on: FEATURE-1101.

- [ ] 5.1 [backend] Move core `billing` (payments, splits, adjustments, void, charges, gateway, webhooks, sweep, review, payment settings) to `domain/`, `services/` and `repositories/`, and delete `billing` from `NOT_YET_MOVED` (D1 to D3, D8); verify `pnpm lint:layers`, `pnpm lint:depcruise` and the billing and demo-payments-seed server tests
- [ ] 5.2 [backend] Move the `billing` API module's routes into `modules/billing/routes/`, and finish its wiring file (D4, D5); verify `pnpm api:contract:check` and the `@waldo/api` tests pass

## 6. FEATURE-1106 · Docs and full check

Depends on: FEATURE-1102, FEATURE-1103, FEATURE-1104, FEATURE-1105.

- [ ] 6.1 [shared] Correct ARCH-002 §2 (the new depcruise rules and `lint:layers`), ARCH-003 (the module shape, `transaction.ts`, DEC-0044 for DEC-0024) and ARCH-004 (the API's modules and platform routes, the wiring files), and move each `updated` date
- [ ] 6.2 [shared] Delete the empty `packages/api/src/routes/` and `NOT_YET_MOVED`, and update `STATUS.md`
- [ ] 6.3 [shared] Run every check, the whole test suite with Redis off and on, the API contract and the end-to-end tests
