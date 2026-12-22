# Tasks

## 0. FEATURE-0100 · Monorepo foundation (ARCH-002)

- [x] 0.1 [shared] Move the Next app to `apps/web`, add `pnpm-workspace.yaml` (`apps/*`, `packages/*`, `tests`) and `turbo.json` as in ARCH-002 §3.1; verify `pnpm build` and `pnpm dev` run through turbo
- [x] 0.2 [shared] Replace Biome with oxlint and oxfmt (double quotes) and add `.oxlintrc.json` and `.oxfmtrc.json` (ignores in its `ignorePatterns`); verify `pnpm lint` and `pnpm format:check` pass on the whole repo
- [x] 0.3 [shared] Add `.dependency-cruiser.cjs` with the rules in ARCH-002 §2 and `pnpm lint:depcruise`; verify a deliberate `packages/` → `apps/` import fails
- [x] 0.4 [shared] Add `.syncpackrc.json` (ARCH-002 §3.4) and the `zod@^4` override; verify `pnpm syncpack:lint` passes
- [x] 0.5 [backend] Add `packages/typescript-config`, `env`, `shared`, `contracts`, `capabilities` and `redis`, copying from maya-flix where ARCH-002 §1.1 says so and renaming to `@waldo/*`; verify `pnpm typecheck` and each package's tests pass
- [x] 0.6 [backend] Add `packages/api` (Hono + `@hono/zod-openapi`, mounted at `apps/web/src/app/api/[[...route]]/route.ts`) and `packages/api-client` (hey-api config from maya-flix) with one `GET /api/v1/health` route; verify `pnpm api:contract` generates the client and `pnpm api:contract:check` passes
- [x] 0.7 [frontend] Add `packages/ui` (theme tokens from the v2 prototype, shadcn on Base UI) and `packages/testing`; verify a component test renders with `renderWithProviders`

## 1. FEATURE-0101 · Foundation

Depends on: FEATURE-0100.

- [x] 1.1 [backend] Add `docker-compose.yml` with PostgreSQL 18 (`postgres` for development, `postgres-test` for tests) and Redis; verify `docker compose up -d` and that `psql` can connect
- [x] 1.2 [backend] Add `packages/db` with Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`), `prisma.config.ts`, the client, `withTx` and `conditionalUpdate` helpers, and scripts `pnpm db:generate`, `pnpm db:migrate`; verify an empty migration runs against the local database
- [x] 1.3 [backend] Add the server env schema in `apps/web/src/env-schema.ts` (built on `@waldo/env`; the generic package holds no Flamingo settings), which checks `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and `ABLY_API_KEY` at start-up, and add `.env.example`; verify `pnpm dev` stops with a clear message when a setting is missing
- [x] 1.4 [shared] Set up Vitest with a test database cloned per worker from a migrated template (`@waldo/testing/db`), and Playwright with phone (375px) and tablet (768px) projects (plus desktop, 1280px, per ARCH-008); verify a sample test passes with `pnpm test` and `pnpm test:e2e`

## 2. FEATURE-0102 · Sign-in and sessions (staff-access)

Depends on: FEATURE-0101.

- [x] 2.1 [backend] Install a pinned Better Auth version. Check each setting listed in design.md D2 against that version's docs and record any differences in design.md. Verify by quoting the confirmed setting names in the task's PR description
- [x] 2.2 [backend] Configure Better Auth in `@waldo/auth`: Prisma adapter, UUID ids, email/password with public sign-up turned off, 12-hour sessions that do not extend, no cookie cache, and the admin plugin with the 7 roles and the banned-user message "Email or password is incorrect". Generate and run its migrations; verify the auth tables exist
- [x] 2.3 [backend] Add the auth Route Handler and the `nextCookies` plugin; verify that a correct password through the handler sets the session cookie and returns the role's first screen
- [x] 2.4 [backend] Add tests for the sign-in scenarios: wrong password and deactivated account show the same message; no password or hash appears in any server response; a session older than 12 hours is refused
- [x] 2.5 [backend] Add `pnpm seed:admin`, which creates the first admin from environment settings with `mustChangePassword` set; verify that running it twice does not create a second admin
- [x] 2.6 [frontend] Add the sign-in page at `/sign-in` styled for phone width; verify with Playwright that the correct password lands on the role's first screen

## 3. FEATURE-0103 · Roles and authorization (staff-access)

Depends on: FEATURE-0102, FEATURE-0105 (5.3), FEATURE-0108 (8.1–8.3).

Rule-based access as in DEC-0028 and design.md D10. Builds on `@waldo/audit` (DEC-0027), the database feature flags (DEC-0026) and `onDenied` on `createGuard`.

- [x] 3.1 [backend] Check that the Better Auth admin plugin works with roles held outside its `roles` option: staff use cases call create user, set role, ban and set password server-side, and the browser cannot reach the admin endpoints. Record the result in design.md D2
- [x] 3.2 [backend] Rebuild `@waldo/authz` as modules, permissions and rules (`createAccess`), with flags read from the principal (`flagsOf`) and the guard (with `onDenied`) kept; verify by porting `authz.test.ts`: default deny, deny wins, a throwing rule fails closed, module off, scope match, allow rule
- [x] 3.3 [backend] Add `Role` and `RolePermission` in a migration after the flag and audit one, move `User.role` to a role key that references `Role.key`, drop the `StaffRole` enum and seed the 7 system roles with their permissions; verify the migration on a database that already holds users
- [x] 3.4 [backend] Replace the catalog in `@waldo/capabilities` with `MODULES`, `PERMISSIONS` (`module.resource.action`, with screens and scopes) and `SYSTEM_ROLES`, and add the `lounge`, `inn`, `requests` and `reporting` flags to `FEATURE_FLAGS`; `can()` and `screensFor()` take a principal. Verify with a unit test that every system role has a screen and that admin-only permissions belong only to admin
- [x] 3.5 [backend] Load the role and its permissions in the session authenticator (`resolve`), add the `requirePermission` middleware, and change the `onDenied` entry in `apps/web/src/server/auth.ts` to the permission key and `{ permission, module, reason, rule }`; verify that a role edit and a module flag switch each apply on the next request
- [x] 3.6 [backend] Add the Data Access Layer (`getStaff`, `requireStaff`, `requirePermission`) as in design.md D3, with `getStaff` using `use cache: private`; verify with tests that a missing session redirects to `/sign-in` and a missing permission is refused
- [x] 3.7 [backend] Add `apps/web/src/proxy.ts`, which only redirects to `/sign-in` when there is no session cookie; verify a signed-out visit to `/admin` redirects and `/sign-in` is never redirected
- [ ] 3.8 [frontend] Add the `(staff)` layout: navigation drawn from `screensFor` and read inside `<Suspense>`, with placeholder landing pages for each system role; verify with Playwright that kitchen staff see only the kitchen screen
- [x] 3.9 [backend] Add the forced password change as a deny rule: users with `mustChangePassword` set are refused every permission except changing their own password, and the refusal names `/change-password`; verify through the API with a temporary password
- [x] 3.10 [backend] Add a test that calls an admin-only action directly with a waiter's session and checks that it is refused, nothing changes and an `auth.denied` entry is written
- [x] 3.11 [backend] Rewrite ARCH-005 for modules, permissions, roles and rules, and correct ARCH-003 (required and switchable modules), ARCH-009 (role tables), `docs/mappings/packages.md` and `packages/authz/README.md`
- [ ] 3.12 [frontend] Add the `/change-password` page and send refused users there; verify the scenario with a temporary password in Playwright

## 4. FEATURE-0104 · Staff management (staff-access)

Depends on: FEATURE-0103.

- [x] 4.1 [backend] Add the conditional-write helper from design.md D7 (conditional update plus a version check) with a test showing that the second of two concurrent writes returns "This record was already handled"
- [x] 4.2 [backend] Add the staff list query and route (name, email, role, status) with no password data; verify no password or hash field is in the response
- [x] 4.3 [backend] Add "add staff" (name, email, one role picked from `Role`) through the admin create-user call, refusing duplicate emails and a missing role; verify both refusal scenarios
- [x] 4.4 [backend] Add editing a staff member's name and role, using the version check, with a deny rule that keeps the last active admin in the admin role; verify a role change takes effect on that person's next request
- [x] 4.5 [backend] Add deactivate (ban plus revoke sessions) and reactivate, refused by rule on one's own account and on the last active admin; verify that a deactivated waiter's next request is refused as signed out
- [x] 4.6 [backend] Add the admin password reset, which sets a temporary password and `mustChangePassword`; verify the staff member is refused everything but changing it at next sign-in
- [ ] 4.7 [frontend] Add the admin staff screen: the list at desktop width, and the add, edit, deactivate, reactivate and password-reset forms showing the refusals from 4.3 to 4.6; verify with Playwright that a signed-in waiter is sent to `/sign-in` on their next action after being deactivated

## 5. FEATURE-0105 · Audit log (audit-log)

Depends on: FEATURE-0101.

- [x] 5.1 [backend] Add the `audit_entry` table and a migration that gives the app's database user only insert permission and adds a trigger that raises an error on UPDATE or DELETE; verify with a test that both fail, including as the table owner
- [ ] 5.2 [backend] Add the `audit(tx, entry)` helper and use it for staff create, edit, deactivate, reactivate and password reset, and role create, edit and delete, inside the same transaction; verify each writes an entry with the values before and after
- [x] 5.3 [backend] Log failed sign-ins through a Better Auth hook, storing the email but never the password typed; verify a wrong password creates one entry
- [x] 5.4 [backend] Document in ARCH-006 §7 which later epics must call `audit()` (rejections, voids, discounts, comps, payments, folio postings, price changes)

## 6. FEATURE-0106 · Live updates (live-updates)

Depends on: FEATURE-0103, FEATURE-0104.

- [x] 6.1 [backend] Add the `realtime` interface (`publish(topic, event)` and a client `subscribe`), with an in-memory version for tests; verify with a unit test that a published event reaches a subscriber
- [x] 6.2 [backend] Add the Ably version: the server publishes using the API key, and a Route Handler gives each browser a listen-only token limited to the topics its permissions allow; verify a waiter's token cannot listen to `cashier`, and that no browser token can publish
- [ ] 6.3 [frontend] Add a client `useLiveRefresh(topics)` hook that calls `router.refresh()` when an event arrives; verify with Playwright that a staff change made in one browser shows in another within 3 seconds
- [ ] 6.4 [frontend] Add the offline notice based on the connection state, and one refetch on reconnect; verify with Playwright by taking the page offline and back online at phone width
- [x] 6.5 [backend] Publish a `staff` event from every staff-management action so open staff lists update; verify with the test from 6.3

## 7. FEATURE-0107 · Deployment readiness

Depends on: FEATURE-0102, FEATURE-0103, FEATURE-0104, FEATURE-0105, FEATURE-0106, FEATURE-0108, FEATURE-0109.

- [ ] 7.1 [backend] Turn on Next's standalone output and add `docs/deploy.md` covering VPS (Docker Compose), shared hosting (standalone Node) and Vercel (with Neon and Ably); verify `pnpm build` succeeds and the standalone server starts locally
- [ ] 7.2 [shared] Run `pnpm lint`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## 8. FEATURE-0108 · Feature flags (DEC-0026)

Depends on: FEATURE-0101.

- [x] 8.1 [backend] Add `@waldo/feature-flags`: evaluation with user and role targets and a window, OpenFeature server and web providers; verify with its unit tests
- [x] 8.2 [backend] Add the `FeatureFlag` and `FeatureFlagTarget` tables, Flamingo's declared flags in `@waldo/contracts` and `FEATURE_FLAGS` env defaults; verify the store reads a flag with its targets and the window check refuses an empty window
- [x] 8.3 [backend] Evaluate the caller's flags in the guard, refuse a flagged capability that is off for them, and add `GET /api/v1/feature-flags/effective`; verify with the capability and API tests
- [x] 8.4 [backend] Add `PUT /api/v1/feature-flags/{key}` (on or off, default, window, role and user targets), audited as `feature-flag.changed` in the same transaction; verify a role target turns `stock` on for bartenders only
- [ ] 8.5 [frontend] Mount `EffectiveFlagsWebProvider` with `@openfeature/react-sdk` in the staff app and reload it after a flag change; verify with Playwright that a screen behind an off flag is hidden
- [ ] 8.6 [frontend] Add the admin flags screen (on or off, default, window, role and user targets) on the route from 8.4; verify with Playwright that a role target can be added and removed

## 9. FEATURE-0109 · Roles and modules admin (staff-access)

Depends on: FEATURE-0104, FEATURE-0105, FEATURE-0108.

- [ ] 9.1 [backend] Add the role use cases and routes: list (name, system or custom, number of staff), create and edit with permissions and scopes, stale keys reported as such; audited, with the version check (DEC-0020); verify that the admin role cannot be edited
- [ ] 9.2 [backend] Add deleting a custom role, refused while any account holds it and for every system role; verify both refusals
- [ ] 9.3 [frontend] Show each switchable module's flag by the module's name in the feature-flag admin, with required modules listed as always on; verify that switching `stock` off hides its screens and refuses its permissions, admin included
- [ ] 9.4 [backend] Publish a `staff` event on every role change; verify with the in-memory realtime that each role write publishes one
- [ ] 9.5 [frontend] Add the roles list and the create and edit role screen: permissions grouped by module, a scope picker where a permission has scopes, stale keys shown as such, delete with its refusals; verify at desktop width
- [ ] 9.6 [frontend] Refresh open screens on the `staff` event; verify with Playwright that removing a permission from a role hides its screen in another signed-in browser on the next action

## Workflow follow-up

- Archive the change with `openspec archive add-staff-access` after review, so its specs move into `openspec/specs/`.
- Update the epic 1 status in `openspec/roadmap.md`.
