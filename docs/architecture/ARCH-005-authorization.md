---
id: ARCH-005
title: Authorization: modules, permissions, roles and rules
status: draft
updated: 2027-01-02
---

# ARCH-005 · Authorization: modules, permissions, roles and rules

What staff may do, and where it is checked. The decisions are DEC-0028 (modules, permissions, roles in the database, rules in code) and DEC-0017 (check inside each use case).

| Part       | What it is                                                   | Where it lives                                 | Who changes it                     |
| ---------- | ------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------- |
| Module     | A part of the app that is on or off as a whole               | `MODULES` in `@waldo/capabilities`             | Code; admin switches it (its flag) |
| Permission | One operation, `module.resource.action`                      | `PERMISSIONS` in `@waldo/capabilities`         | Code                               |
| Role       | A named set of permissions; an account has exactly one       | `Role` and `RolePermission` tables             | Admin (FEATURE-0109)               |
| Rule       | A typed condition that refuses, or allows, whatever the role | `ACCOUNT_RULES`, and each core module's domain | Code                               |

## 1. The engine (`@waldo/authz`)

`createAccess({ modules, permissions, rules, flagsOf })` is generic, has no dependencies and runs in the app's process. A mistake in the definitions (an unknown module, a rule that names a missing permission) throws at start-up. `check(principal, permission, { scope, resource, context })` answers a decision by going down this list and stopping at the first that applies:

| Step                                                       | Result  | `reason`                        |
| ---------------------------------------------------------- | ------- | ------------------------------- |
| The code declares no such permission                       | refused | `unknown-permission`            |
| The module's flag is off for this principal                | refused | `module-off`                    |
| A deny rule applies                                        | refused | `denied-by-rule`, with the rule |
| The permission has scopes and the check names none of them | refused | `invalid-scope`                 |
| The role holds the permission, for this scope or for all   | allowed | `allowed`                       |
| An allow rule applies                                      | allowed | `allowed`, with the rule        |
| Otherwise                                                  | refused | `out-of-scope` or `not-granted` |

- Admin's grants are `"*"`: every permission, later ones included. Steps 1 to 4 hold for admin too.
- A rule whose condition throws fails closed: a deny rule refuses, an allow rule does not allow.
- A refusal's message is generic. A rule may carry its own (`refusal`), with details for the client, when the reason is the caller's to act on.

## 2. Flamingo's catalog (`@waldo/capabilities`)

- `MODULES` are the ARCH-003 modules. Six are required and have no flag; `lounge`, `inn`, `stock`, `requests` and `reporting` each name a flag in `FEATURE_FLAGS`.
- `PERMISSIONS` lists each permission with its name, its scopes (`service.ticket.advance` has `bar` and `kitchen`) and the screens it opens. An epic adds a permission in the change that first checks it, with a migration that grants it to the system roles.
- `SYSTEM_ROLES` is what the migrations seed. A test compares the seeded rows with it. After that the tables decide, so code never reads a role's permissions from this constant.
- `createStaffAccess(rules)` builds the engine with the account rules: everyone may change their own password, and an account with a temporary password may do nothing else.
- `can(actor, permission, { scope })` and `screensFor(actor)` run the same check for buttons and navigation, so the two never disagree.

Rules about records (an owner-only edit, a discount limit) belong to core modules, in `core/<module>/domain/access-rules.ts`. The app passes them to `createStaffAccess`, so the guard and the use cases check the same list. The staff module's (`STAFF_ACCESS_RULES`) deny `staff.account.manage`:

- `own-account`: deactivating, or resetting the password of, one's own account.
- `last-active-admin`: moving the last active admin to another role, or deactivating them. The use case takes a transaction-scoped advisory lock before counting active admins, so two admins cannot remove each other at once.

Both need the facts the use case loads (`staffCheck(facts, change)` builds the resource and context), so the route's own check, which has none, is never refused by them.

The role rules (`ROLE_ACCESS_RULES` in `core/staff/domain/role-rules.ts`, part of `STAFF_ACCESS_RULES`) deny `staff.role.manage`, with facts from `roleCheck(facts, change)`:

- `admin-role`: editing or deleting the admin role, which holds every permission.
- `system-role`: deleting any of the 7 system roles. The others may be renamed and given other permissions.
- `role-in-use`: deleting a role that any account holds, deactivated ones included.

Role management (`packages/core/src/staff/services/roles.ts`, routes `GET`/`POST /api/v1/roles`, `PATCH`/`DELETE /api/v1/roles/{key}`) checks each grant against `PERMISSIONS` and its scopes, so an undeclared key or scope is refused on save. A stored one the code no longer declares is listed with `stale: true` and grants nothing; saving the role without it removes it. A custom role's key comes from its name and never changes. An edit is version-checked (DEC-0020), and every write is audited in its transaction and signals `staff` after commit (ARCH-006 §3).
Lounge reservations (EPIC-05/D12, migration `lounge_permissions`) add five permissions behind the `lounge` flag: `lounge.reservation.view`, `lounge.reservation.book` (book, change, cancel, no-show), `lounge.reservation.seat`, `lounge.reservation.contact` (the guest's phone in answers) and `lounge.settings.manage` (the default length). Waiters and front desk hold view, book and seat; only front desk holds contact; only admin (every permission) manages the settings. `GET /lounge/settings` is open to book or manage, because the booking form reads the default length. Front desk may read neither the table board nor the staff list, so book also opens `GET /reservations/places` and seat `GET /reservations/waiters` (ids, names, labels and seats only). Contact decides only whether the phone is shown: whoever holds book may send a new one in a change (EPIC-05/D7). `lounge.reservation.view` opens `/reservations` (ARCH-007 §15).
Inn stays (EPIC-06/D22, migration `inn_permissions`) keep `inn.room.view`, `inn.booking.manage` and `inn.room.clean` and add five, all behind the `inn` flag: `inn.room.out-of-order` (housekeeping and front desk: out of order and fixed), `inn.folio.manage` (front desk: the folio, its payments, charges and corrections), `inn.folio.charge` (waiter, bartender and cashier: the chargeable rooms and charge to room), `inn.room.manage` and `inn.settings.manage` (admin only: room types, rooms and the inn times). A room status change needs `inn.room.clean` for the cleaning steps and `inn.room.out-of-order` for out of order and fixed, so its route checks either and the use case checks the one its target status needs; the housekeeping board takes `inn.room.clean` or `inn.room.view`. Charge to room checks `inn.folio.charge` first and billing's take rule after it, so the inn flag decides it; front desk, without `inn.folio.charge`, is refused. A folio charge on `/charges/{id}` needs `inn.folio.manage`, with no requester exception. The guest's phone and ID are in answers only through `inn.booking.manage`'s routes, and the board shows a folio's balance only to `inn.folio.manage`. The night-audit job checks no permission. Of the new permissions only `inn.room.manage` opens a screen, `/admin/rooms` (ARCH-007 §18).

Reporting (EPIC-07/D2) adds two permissions behind the `reporting` flag, with no migration: `reporting.dashboard.view` (the dashboard) and `reporting.report.view` (the revenue, tips and exceptions reports and their exports). No system role but admin holds them, through `*`; admin may give them to a custom role. The audit log viewer and its export stay on `staff.audit.view`, in the required `staff` module, so they still answer while `reporting` is off. `reporting.dashboard.view` opens `/admin/today` (ARCH-007 §22) and `reporting.report.view` opens `/admin/reports`. Each route checks its permission in its middleware before the query is read.

Booking requests (EPIC-08/D8, migration `public_site_permissions`) add `requests.request.view` and `requests.request.handle`, behind the `requests` flag, granted to front desk (admin holds them through `*`), and `settings.site.manage` in the `settings` module, which no flag switches off and only admin holds. They open `/requests` (the view permission) and `/admin/site`. Replacing a table's QR code uses the existing `venue.table.manage`. Guests have no actor: the public routes read flags with `guestFlag` (`ApiDeps`), which evaluates a flag with no subject, so a guest gets the flag's default whatever its user or role targets (`guestFlags()` in `apps/web/src/server/feature-flags.ts`).

Stock (EPIC-09/D10, migration `stock_permissions`) adds six permissions behind the `stock` flag. `stock.item.view` and `stock.waste.record` are scoped `bar` and `kitchen`, granted to the bartender for `bar` and the kitchen for `kitchen`; `stock.delivery.receive`, `stock.count.record`, `stock.item.manage` and `stock.recipe.manage` are admin's only, through `*`. A scoped route checks with `requirePermissionInAnyScope` (`@waldo/api`'s middleware: granted in some scope), and the use case then checks the item's own station. `stock.item.view` opens `/stock` in either scope (§4). Whether tickets use stock, servings left are counted and items sell out by themselves follows the `stock` flag's value for the venue (`venueFlag` in `apps/web/src/server/feature-flags.ts`, a flag with no subject, as `guestFlag`), not the acting person's flags; the permissions follow the person's, as every other module's do.

## 3. The guard

`createGuard({ authenticate, access, onDenied })` is the one handler for every entry point: `identify(headers)`, `requirePrincipal(headers)` and `authorize(headers, permission, options)`. It throws `AuthenticationError` (401) or `AuthorizationError` (403), which `@waldo/api` turns into the `{ error }` envelope with the rule's details. `onDenied` sees every refusal first; Flamingo writes it as a buffered `auth.denied` audit entry (ARCH-006 §7).

`apps/web/src/server/auth.ts` builds Flamingo's guard. On every call it reads the session from Postgres, then the role with its grants and the caller's flags through the access cache: Redis when it is on, for 60 s, else Postgres (ARCH-006 §4). The session itself is never cached, so a deactivated account is refused on its next request. The role, staff and flag use cases clear what they changed through `ctx.cache` once their transaction commits and before they answer, so an edited role, a changed account and a switched module also apply to the next request, on every instance. An edit to the tables that bypasses the use cases applies within the 60 s. A stored permission the code no longer declares grants nothing and is logged once.

## 4. Where it is checked

- **API routes:** `requirePermission(guard, permission, scope?)` is Hono middleware that runs before the body is read; `requirePrincipal(guard)` only needs a session.
- **Use cases** (`@waldo/core`): call `ctx.access.assert(ctx.actor, permission, …)` first, so no entry point can skip the check (DEC-0017), and again with the record's facts where a rule needs them. `apps/web/src/server/context.ts` gives them an `assert` that writes each refusal as `auth.denied`, as the guard does.
- **Pages:** `apps/web/src/server/staff.ts` is the Data Access Layer (EPIC-01/D3). `getStaff()` and `requireStaff()` are for drawing, `requirePermission()` checks against the database now, and `requireScreen(path)` sends a refused person to their own first screen. When several permissions or scopes open a screen (`permissionsForScreen`), it checks the one the person holds, so the kitchen's visit to `/stock` is not audited as a refusal of the bar's.
- **Proxy:** `apps/web/src/proxy.ts` only looks for a session cookie. It is never the check.
- **Better Auth** decides nothing about roles; its admin endpoints are not served (ARCH-006 §2).

## Code

`packages/authz/`, `packages/capabilities/`, `packages/db/src/role-store.ts`, `packages/api/src/middleware/principal.ts`, `apps/web/src/server/auth.ts`, `apps/web/src/server/access-cache.ts`, `apps/web/src/server/context.ts`, `apps/web/src/server/staff.ts`, `packages/core/src/staff/domain/access-rules.ts`, `packages/core/src/staff/domain/role-rules.ts`, `packages/core/src/staff/services/roles.ts`.
