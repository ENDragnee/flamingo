---
id: ARCH-008
title: Testing
status: draft
updated: 2026-12-21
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

`@waldo/testing` exports `./setup`, `./db` (harness), `./factories` (faker-based builders per model), `./msw` and `./render`.
