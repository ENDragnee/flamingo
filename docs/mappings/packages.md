# Packages

Every workspace package, what it is for and where it is described. `pnpm docs:check` fails when a package in `apps/`, `packages/` or `tests/` is missing here. The import rules between them are ARCH-002 §2; the full catalog, with reuse sources, is ARCH-002 §1.1.

## Built

| Package                    | Path                         | Purpose                                                                                             | Described in                                                                    |
| -------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `@waldo/web`               | `apps/web`                   | The one deployable: Next.js pages, layouts and the mounted API                                      | ARCH-007, [`apps/web/AGENTS.md`](../../apps/web/AGENTS.md)                      |
| `@waldo/api`               | `packages/api`               | Hono app factory for `/api/v1`, OpenAPI spec generation                                             | ARCH-004                                                                        |
| `@waldo/api-client`        | `packages/api-client`        | hey-api client generated from `openapi.json`                                                        | ARCH-004 §4                                                                     |
| `@waldo/chapa`             | `packages/chapa`             | Chapa client and adapter onto the payment port                                                      | DEC-0041, EPIC-04/D11, [README](../../packages/chapa/README.md)                 |
| `@waldo/contracts`         | `packages/contracts`         | zod schemas for API bodies, error codes, envelopes                                                  | ARCH-004                                                                        |
| `@waldo/capabilities`      | `packages/capabilities`      | Modules, permissions, system roles and account rules; `can()`, `screensFor()`                       | ARCH-005 §2                                                                     |
| `@waldo/core`              | `packages/core`              | Business modules; `settings`, `staff`, `venue` so far                                               | ARCH-003                                                                        |
| `@waldo/auth`              | `packages/auth`              | Better Auth for staff accounts, session authenticator                                               | ARCH-006 §2, DEC-0015, [README](../../packages/auth/README.md)                  |
| `@waldo/authz`             | `packages/authz`             | In-process access check and guard, no sidecar                                                       | ARCH-005, DEC-0028, [README](../../packages/authz/README.md)                    |
| `@waldo/audit`             | `packages/audit`             | Audit writer: transactional and buffered delivery, redaction, diff                                  | ARCH-006 §7, DEC-0027, [README](../../packages/audit/README.md)                 |
| `@waldo/feature-flags`     | `packages/feature-flags`     | Flag evaluation, OpenFeature server and web providers                                               | ARCH-006 §9, DEC-0026, [README](../../packages/feature-flags/README.md)         |
| `@waldo/db`                | `packages/db`                | Prisma 7 schema, migrations, client, `withTx()`, `conditionalUpdate()`                              | ARCH-006 §1, ARCH-009, [README](../../packages/db/README.md)                    |
| `@waldo/env`               | `packages/env`               | Settings checked at start-up, `.env` loading                                                        | ARCH-006 §8                                                                     |
| `@waldo/redis`             | `packages/redis`             | Optional Redis: rate limits, cache, idempotency store, pub/sub for `redis-sse`, in-memory fallbacks | ARCH-006 §4, [README](../../packages/redis/README.md)                           |
| `@waldo/payments`          | `packages/payments`          | Payment provider port, settlement rules, contract tests and the `simulated` provider                | ARCH-006 §5, DEC-0041, EPIC-04/D11, [README](../../packages/payments/README.md) |
| `@waldo/realtime`          | `packages/realtime`          | Realtime port: publish, subscribe, listen-only tokens; memory, Ably and SSE adapters                | ARCH-006 §3, DEC-0019                                                           |
| `@waldo/shared`            | `packages/shared`            | Money in santim, business dates, `Clock`, `Result`, UUID v7                                         | DEC-0021                                                                        |
| `@waldo/ui`                | `packages/ui`                | Components and theme tokens                                                                         | ARCH-007, [README](../../packages/ui/README.md)                                 |
| `@waldo/testing`           | `packages/testing`           | Vitest setup, per-worker test database, msw, `renderWithProviders`                                  | ARCH-008                                                                        |
| `@waldo/typescript-config` | `packages/typescript-config` | Shared tsconfigs                                                                                    | [README](../../packages/typescript-config/README.md)                            |
| `@waldo/e2e`               | `tests`                      | Playwright tests at phone, tablet and desktop widths                                                | ARCH-008                                                                        |

## Planned

| Package            | Purpose                                            | Arrives with | Described in          |
| ------------------ | -------------------------------------------------- | ------------ | --------------------- |
| `@waldo/yagoutpay` | YagoutPay client and adapter onto the payment port | FEATURE-0409 | DEC-0041, EPIC-04/D11 |
