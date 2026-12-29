# Design

## Context

- Epic 1 gives sign-in, roles stored in the database with permissions declared in `@waldo/capabilities` (DEC-0028), the audit helper, the realtime port and the conditional-write helper. The monorepo layout, layers and request flow are in ARCH-002 to ARCH-005 ().
- The menu and floor tables already exist in the `init` migration in `packages/db`: `MenuCategory` (one optional `parentId`), `MenuItem` (`station`, `soldOutReason`, `hiddenAt`), `MenuServe` (`price`, `retiredAt`), `Section`, `DiningTable` (`label`, `seats`, `waiterId`, floor-plan box, `qrCode`, `removedAt`). Constraints: `menu_serve_price_positive`, `dining_table_label_live` (unique among live tables, citext), `dining_table_seats`.
- `Bill`, `RoundItem` and `Reservation` are also in the schema already, although epics 3 and 5 build their behavior. Epic 2 can therefore query them for its "has this ever been on a bill" and "open bill or future reservation" checks.
- The v2 prototype sells drinks in serves (Single 40 ml, Double 80 ml, Bottle) and nests categories one level ("Alcohol drinks" › "Cocktails"). The specs now say so (see the changes to `menu-catalog`).
- Admin screens are used on a laptop; the sold-out toggle is also used on station tablets and the cashier screen.

## Goals / Non-Goals

**Goals:**
- `menu` and `venue` modules in `@waldo/core`, with API routes and contracts, that epics 3, 5, 8 and 9 build on.
- One read model of the orderable menu that every ordering screen uses, kept live by signals.
- Price history that later epics never have to recompute: the bill line copies the price.
- Tables with a QR code value from the moment they are created, so epic 8 only prints and replaces it.

**Non-Goals:**
- Editing table positions on a floor plan. The floor-plan box columns keep their defaults and the table board lays tables out in a grid per section.
- Menu photos and uploads (`imageKey` stays empty). Hosting has no local disk; uploads need an object store, decided with epic 8.
- Recipes and stock on serves. That is `add-stock`.
- Time-based pricing (happy hour), which is out of v1.

## Decisions

### D1. Two modules, three capability groups
- `packages/core/src/menu/` owns `MenuCategory`, `MenuItem`, `MenuServe`. `packages/core/src/venue/` owns `Section` and `DiningTable`.
- Capability keys in `@waldo/capabilities`:
  - `menu.manage` (admin): categories, items, serves, prices, hide and delete.
  - `menu.mark-sold-out:bar` and `menu.mark-sold-out:kitchen`: cashier gets both, bartender `:bar`, kitchen `:kitchen`, admin through `*`. The use case compares the item's station with the grant, which is how the "bartender and a kitchen item" scenario is refused.
  - `menu.view` (every role that orders or prepares: waiter, bartender, cashier, kitchen, admin).
  - `venue.manage` and `venue.assign` (admin).
- API: `/api/v1/menu/categories`, `/menu/items`, `/menu/items/{id}/serves`, `/menu/items/{id}/sold-out`, `/menu/items/{id}/hide`, `/venue/sections`, `/venue/tables`, `/venue/tables/{id}/waiter`, `/venue/tables/share-evenly`. Contracts in `@waldo/contracts` (`menu.ts`, `venue.ts`).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0028, FEATURE-0201 (PR #33):* The capability keys above became DEC-0028 permissions, keyed `module.resource.action`, declared in `PERMISSIONS` (`packages/capabilities/src/permissions.ts`), some with scopes. The 7 system roles get their grants in `SYSTEM_ROLES` (`system-roles.ts`) and in a migration that inserts the same `RolePermission` rows; admin holds every permission and has no rows. Admin may later edit the other roles' grants. `menu.manage` is `menu.item.manage` (admin, declared by epic 1). `menu.mark-sold-out:bar` and `:kitchen` are `menu.item.mark-sold-out` with scopes `bar` and `kitchen` (cashier both, bartender `bar`, kitchen `kitchen`); the use case checks it in the scope of the item's station (`{ scope: item.station }`). `menu.view` is `menu.item.view` (waiter, cashier, bartender, kitchen). `venue.manage` is `venue.table.manage` (admin, declared by epic 1): sections and tables. `venue.assign` is `venue.table.assign` (admin): assign waiters and "Share evenly". That makes five permissions.

### D2. Serves carry the price
- Every item has at least one live serve. Creating an item with only a price creates one serve named "Regular", and screens hide that name when it is the only serve.
- A price change updates `MenuServe.price` with the version check and writes `menu.price-changed` with the old and new price.
- A serve that was ever on a bill is retired (`retiredAt`), never deleted. The domain refuses to retire an item's last live serve.
- **Bill lines copy the price.** `RoundItem.unitPrice` and `serveName` are copied by epic 3 when a round is sent to the cashier (see EPIC-03/D4). That is why the spec says a new price applies to items "sent to the cashier after the change".
- **Alternative:** a price on `MenuItem` plus optional serve prices. Rejected: two places for a price, and every reader has to know which one wins.

### D3. One level of category nesting, checked in the domain
- `parentId` may point only at a category that has no parent, and a category that has children may not be given a parent. The domain checks both; the schema allows deeper trees, so the check must stay in `menu/domain`.
- Reorder is one call with the ordered ids of one sibling group (`PUT /menu/categories/order`). It rewrites `sortOrder` in one transaction. Two admins reordering at once is harmless: the last order wins.
- Items sort inside a category by `sortOrder`, then name.

### D4. Sold out, hidden and deleted are three different things
- **Sold out** (`soldOutReason = manual`): still listed, cannot be added. Set and cleared with a conditional update on the current reason. Audited as `menu.sold-out` / `menu.available` (the v2 prototype logged these too). The `out_of_stock` reason belongs to `add-stock` and is never set or cleared here.
- **Hidden** (`hiddenAt`): not listed on any menu. Used when an item was on a bill.
- **Delete**: a hard delete inside a transaction. `RoundItem → MenuItem` is `Restrict`, so a foreign-key error (Prisma `P2003`) is mapped to a domain error that offers "Hide from menu". There is no separate pre-check query that could race with a round being sent.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, EPIC-09 FEATURE-0901 (PR #125):* sold out has a second writer, `menu.setStockSoldOut`, which sets and clears only `soldOutReason = out_of_stock` with a reason and a cause and never touches a manual sold out; with no actor its `menu.sold-out` and `menu.available` entries are labelled "Stock" (EPIC-09/D5, D18).

### D5. One orderable-menu read model, refreshed by signals
- `menu.listOrderable(ctx)` returns categories → items → live serves, with sold out and hidden applied, for the ordering screens of epic 3 and the station sold-out lists. It is not cached: sold out must be current.
- Every menu write adds a `menu.changed` event. After commit the API publishes it on `floor`, `bar`, `kitchen`, `cashier` and `admin`. Open menus invalidate their query and refetch.
- The public menu in epic 8 will be cached with a `menu` tag. Packages may not import Next, so `createApiHandler(deps)` gets an `onEvents` callback from `apps/web`, which calls `revalidateTag("menu")` for `menu.*` events. Epic 2 adds the callback; epic 8 adds the cached page.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0201 (PR #33):* Every menu write adds a `menu.changed` event (`{ type: "menu.changed", id }`, the item or category id) through `ctx.events` on `floor`, `cashier`, `bar` and `kitchen` (`REALTIME_AREAS` in `@waldo/contracts`). There is no admin area: admin holds every permission, so it may listen to every area (`topicsFor`), and its menu screens follow these topics. A role edited to hold `menu.item.manage` alone would hear none of them; its screens refetch on focus. Venue writes add `venue.changed` (`id`: the section or table id) on `floor` and `cashier`, the screens that show tables and their waiters.
- *2026-12-26, FEATURE-0205 (PR #39):* There is no `onEvents` callback on `createApiHandler`: signals never pass through `@waldo/api` (use cases add them to `ctx.events`, which `apps/web` builds in `eventCollector`), so the collector calls `revalidateTag("menu", "max")` once per request that adds a `menu.*` event. Epic 2 adds the call; epic 8 adds the cached page.
- *2026-12-26, DEC-0037, DEC-0039, Redis work (PR #52):* "It is not cached" no longer holds: with Redis on, `listOrderable` is cached (ARCH-006 §4) and every menu write clears it after its commit, before the answer, so sold out stays current; with Redis off it reads Postgres each time. Signals are added inside the write's transaction and sent through the outbox; the `menu` tag is marked stale after the commit.
- *2026-12-29, EPIC-08 FEATURE-0801 (PR #109):* the `menu` tag is no longer expired by the realtime collector. `appCache.invalidate` (`apps/web/src/server/cache.ts`) expires it for `{ kind: "menu" }` with `revalidateTag("menu", { expire: 0 })`, after the Redis menu generation is bumped, so the public menu (EPIC-08/D18) never serves a menu older than the Redis copy.

### D6. Money entry
- Admin types prices in ETB, with up to two decimals. The form parses with `etb()` from `@waldo/shared` into integer santim; the API contract carries integer santim only and refuses zero, negatives and fractions of a santim.
- Screens format with `formatEtb`. No float ever reaches the database.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0203 (PR #36):* The form parses with `parseEtb()` from `@waldo/shared`, not `etb()`; `etb()` formats santim for display.

### D7. Tables: unique live labels, a QR value from the start, soft removal
- Labels are unique among live tables (`dining_table_label_live`, citext, so "v1" and "V1" collide). A unique-violation (`P2002`) maps to "Table label already exists".
- `qrCode` is 16 random bytes in base64url, made with `crypto.getRandomValues` when the table is created. It is never derived from the label. Epic 8 adds "replace code" and printing.
- Removing a table sets `removedAt`. The use case refuses when the table has an open bill (`Bill.status = open`) or a reservation that has not ended (`Reservation.endsAt > now` and status live). The table admin screen shows the remove action disabled in those cases, as the spec asks.
- Moving a table to another section is an edit with the version check.

### D8. Sections are soft-removed too (schema change)
- `Section` has no `removedAt` today. Past tables, reservations and booking requests point at sections with `Restrict`, so a section that ever had a table could never be removed.
- Add `Section.removedAt` in a migration. Removing a section sets it, and the unique name becomes unique among live sections (partial unique index `section_name_live`, replacing `Section_name_key`).
- The domain refuses removal while the section has live tables, with the message the spec asks for.

### D9. Waiter assignment and "share evenly"
- `DiningTable.waiterId` may only point at an active user (not banned) whose role is waiter. The use case checks this through `staff`'s public API.
- **Share evenly** takes the live tables in section order, then label in natural order (T2 before T10), and the active waiters by name, and gives each waiter one block of neighbouring tables: sizes differ by at most one, and the first waiters get the extra table. v0 dealt tables out one by one (`i % n`); blocks keep a waiter's tables next to each other on the floor. It runs in one transaction and writes one audit entry (`venue.tables-shared`).
- With no active waiters the action is refused with a message, and nothing changes.

### D10. Losing the waiter role unassigns tables, without a module cycle
- `staff` (epic 1) deactivates and changes roles. `venue` needs `staff` to check assignees. If `staff` also called `venue`, the two modules would import each other.
- `staff` exposes `onWaiterRoleLost(listener)`. `createCore()` registers `venue.unassignWaiter` at start-up. `staff.deactivate` and `staff.changeRole` call the listeners inside their own transaction, so the unassignment commits or rolls back with the staff change.
- After commit a `venue.changed` event refreshes the table board and the admin tables screen.

### D11. Screens
- `/admin/menu`: categories (drag to reorder, nest one level), item list with search and category chips as in the v2 prototype, item form with serves and prices. Desktop width (1280 px).
- `/admin/tables`: sections and their tables, assigned waiter per table, "Share evenly", disabled remove for occupied tables. Desktop width.
- A sold-out list on the station screens (tablet, 768 px) and the cashier screen, filtered to the items the role may change.
- The orderable menu component lives in `apps/web/src/features/menu/` so epic 3's waiter screen (375 px) can reuse it.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0031, FEATURE-0201 (PR #33):* Screens follow the v4 prototype; this epic was written against v2, and where v4's menu or tables screens differ from what is described here, v4 wins. The seed data still comes from v2's menu (task 9.1).

## Risks / Trade-offs

- **[Admin changes a price during service]** → Drafts that are not yet sent pick up the new price at send time, and the waiter sees the changed line (epic 3). Approved rounds never change.
- **[Mapping database errors to domain messages]** → Only two codes are mapped (`P2002` unique, `P2003` foreign key), each by constraint name, with a test per mapping. Any other database error is a 500.
- **[Listener registration in `createCore()` is easy to forget in tests]** → Tests build core through the same `createCore()`; a test deactivates a waiter and checks the tables are unassigned.
- **[Partial unique index on section names replaces a Prisma `@unique`]** → Prisma loses the `findUnique` by name. Nothing needs it; lookups are by id.

## Migration Plan

1. One migration made with `--create-only`: add `Section.removedAt`, drop `Section_name_key`, add `section_name_live`. Update `floor.prisma` so `prisma validate` and the migration agree.
2. One migration grants the new permissions to the system roles (D1), as `SYSTEM_ROLES` says.
3. `pnpm db:seed` loads the v2 demo menu, sections and 15 tables.
4. Rollback: deploy the previous build. The new column is nullable and unused by older code.

## Open Questions

None. Both were settled when FEATURE-0201 started:

- "Share evenly" uses every active waiter, as v0 did, not only those signed in (D9).
- Tables show as a grid per section, not a drawn floor plan; the floor-plan columns keep their defaults (Non-Goals).
