---
id: ARCH-008
title: Testing
status: draft
updated: 2026-12-29
---

# ARCH-008 · Testing

Unit, integration and end-to-end tests: what each covers and where it runs.

| Level         | Tool                           | Where                                  | Covers                                                                                                                                          |
| ------------- | ------------------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain unit   | Vitest                         | `packages/core/src/*/domain/*.test.ts` | splits (333.34 / 333.33 / 333.33), discount clamping, state machines, availability math                                                         |
| Use case + DB | Vitest + real Postgres         | `packages/core/tests/`                 | conflicts, constraints, audit rows, append-only triggers. Each worker gets a DB cloned from a migrated template (`CREATE DATABASE … TEMPLATE`). |
| API           | Vitest, Hono `app.request()`   | `packages/api/tests/`                  | auth, role refusals, envelope, idempotency, webhook signature                                                                                   |
| Mounted route | Vitest + real Postgres         | `apps/web/tests/server/`               | sign-in, sessions and refusals through the `/api` route with Flamingo's own settings (the `server` Vitest project)                              |
| Contract      | `api:contract:check`           | CI                                     | spec and client not stale                                                                                                                       |
| Component     | Vitest + Testing Library + msw | `apps/web`, `packages/ui`              | forms and boards against mocked API                                                                                                             |
| E2E           | Playwright                     | `tests/`                               | real flows on phone/tablet/desktop projects, `simulated` payments, `redis-sse` realtime with two browser contexts                               |

Playwright serves the built app against its own database: before it starts the standalone server (`apps/web/.next/standalone`, as deployed: docs/deploy.md), `tests/e2e/support/reset-database.ts` drops and recreates `flamingo_e2e` on the `TEST_DATABASE_URL` server, applies every migration and seeds the accounts in `tests/e2e/support/accounts.ts` (one per role, a second waiter, and one waiter with a temporary password per project, so projects run at once). A server already running is never reused. Each project sends its own `x-forwarded-for`, so the sign-in rate limit counts each project apart. The test server runs live updates on `redis-sse` against the Redis from `docker compose` (`REDIS_ENABLED=true`, `REDIS_URL`, default `redis://localhost:6379`, prefix `flamingo-e2e`), so two browser contexts see each other's changes (`live-updates.spec.ts`: one change within 3 seconds at desktop width, and going offline and back at phone width). A spec that changes a venue-wide setting, such as a feature flag (`feature-flags.spec.ts`), runs in the desktop project only and in serial, and puts the setting back as it found it. Specs for admin screens built for desktop width (`staff-admin.spec.ts`, `roles.spec.ts`) also run in the desktop project only. "Share evenly" gives every table in the venue a waiter, so the test that uses it (`tables-admin.spec.ts`) and the tests that open tables (`cashier.spec.ts`) take turns through the `tablesHeld` fixture (`tests/e2e/support/tables-lock.ts`). Next keeps a route it left mounted but hidden (React `<Activity>`), so specs find controls by role, which skips hidden elements, or filter text to what is visible; they add their own accounts and sign in from their own `x-forwarded-for`, so they use up no other spec's sign-in limit.

`@waldo/testing` exports `./setup`, `./db` (harness), `./factories` (faker-based builders per model), `./msw` and `./render`.
