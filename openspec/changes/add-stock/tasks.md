# Tasks

Built after EPIC-11, EPIC-07 and EPIC-08, in the module layout of DEC-0044. FEATURE-0901 is the base. FEATURE-0902 to FEATURE-0907 and the seed (FEATURE-0911) then run as parallel backend lanes, each in its own files, so lanes meet only in one line each of the `index.ts` files:

| Lane | `packages/core/src/stock/` | `packages/api/src/modules/stock/routes/` | `apps/web/src/server/api/stock/` | Reads outside `stock` (read-only) | Edits outside `stock` |
| --- | --- | --- | --- | --- | --- |
| 0902 stock items | `services/items.ts`, `repositories/items.ts` | `items.ts` | `items.ts` | `MenuServe`, `MenuItem` (the recipes that use an item), `BusinessDay` (through the base's `repositories/day.ts`) | none |
| 0903 recipes | `services/recipes.ts`, `repositories/recipes.ts` | `recipes.ts` | `recipes.ts` | `MenuServe`, `MenuItem`; `menu.lockServeForRecipe`, `menu.bumpServeVersion` (the base's) | none |
| 0904 ticket use and servings left | `services/usage.ts`, `services/servings.ts`, `repositories/usage.ts` | `servings.ts` | `servings.ts` | `MenuServe`, `MenuItem` (live serves) | none: the base's `createCore()` and service hooks already call `usage.ts` and `servings.ts` |
| 0905 deliveries, waste and counts | `services/movements.ts`, `repositories/movements.ts` | `movements.ts` | `movements.ts` | — | none |
| 0906 item history | `services/history.ts`, `repositories/history.ts` | `history.ts` | `history.ts` | `Ticket` (its label), `User`, `BusinessDay` | none |
| 0907 sync job | `services/sync.ts`, `repositories/sync.ts` | — | `sync.ts` (the job) | `MenuServe`, `MenuItem` | none: the base registers the job's slot in `apps/web/src/server/api/platform.ts` |
| 0911 seed | — | — | — | `MenuItem`, `MenuServe`, `User` | `apps/web/scripts/demo-stock.ts` (new), one line in `apps/web/scripts/seed-demo.mjs` |

The base leaves one `// FEATURE-09NN` comment line per lane in `packages/core/src/stock/index.ts`, creates `services/usage.ts` and `services/servings.ts` with `undefined` exports that `createCore()` skips until FEATURE-0904 replaces them (design.md D2), declares every lane's route behind its permission (each answering `unavailable` until its lane wires it; design.md D16), and has every wiring file export `undefined`. Each lane replaces its own lines and files. The deps signatures in `packages/api/src/modules/stock/deps.ts`, the contracts in `stock.ts`, `applyMovements` and the shared repositories (design.md D1), the service hooks and `createCore()` (D2), `menu`'s three exports (D5, D9), `venueFlag` (D10) and `requirePermissionInAnyScope` (D10) are the base's; changing one is a shared edit for the coordinator. `openapi.json` and the generated client are regenerated after the lanes merge. The screens are their own groups (FEATURE-0908 to FEATURE-0910), so no backend lane waits for a screen.

## 1. FEATURE-0901 · Schema, permissions, contracts, the ledger and the hooks

- [x] 1.1 [backend] Add the migration `stock` of design.md D21 (`stock_movement_consume_once`, the CHECKs `stock_movement_sign`, `stock_movement_ticket`, `stock_movement_reason_length`, `stock_item_texts`, `stock_item_pack`, `stock_item_levels` and `serve_component_max`, the columns `StockItem.category` and `countedAt`, and the index `StockMovement(businessDayId, stockItemId)`); verify with DB tests that each new CHECK refuses a bad row and accepts a good one (a positive `consume`, a `waste` with a `ticketId`, a `receive` of 0, a pack size without a name, a loss of 5001, a recipe of 100,001), that a second `consume` row for one ticket and stock item fails, that `UPDATE` and `DELETE` on `StockMovement` fail (the "Wrong delivery entered" scenario's database half), and that the existing demo seed still loads
- [x] 1.2 [backend] Add the six permissions of design.md D10 to `PERMISSIONS` (the two scoped ones with `bar` and `kitchen`, `/stock` as their screen in each scope, listed once by `screensFor`), the grants in `SYSTEM_ROLES` and the migration `stock_permissions`; verify with a unit test that the bartender holds view and waste for `bar` only, kitchen staff for `kitchen` only, the waiter, cashier, front desk and housekeeping hold none (the "Cashier tries the stock list" scenario's grants half), only admin holds receive, count, manage and recipe, and every `stock.*` permission is refused with `module-off` while the `stock` flag is off
- [x] 1.3 [backend] Add the `stock.ts` contracts of design.md D15 (with `STOCK_MESSAGES`, `STOCK_CONFLICT_REASONS` and the limits), the `stock.changed` signal, the audit actions of design.md D18 in `AUDIT_ACTIONS` and the `stock` group; regenerate the client; verify the contract tests and `pnpm api:contract:check` pass, that the item schemas give design.md D12's messages (a pack size without a name, a loss of 12.345, a name of 81 characters), that `lossPercent` 12 parses to `lossBp` 1200, that waste refuses a blank reason, and that every audit action is still in exactly one group
- [x] 1.4 [backend] Create the `stock` module in `packages/core/src/stock/` (served as `@waldo/core/stock`) with the lane files and slots above, the domain of design.md D1 (`amountFor` of D3, `servingsLeft` of D4, `soldOutVerdict` of D5, `packsOf` of D6, `lowStockCrossing` of D8, the recipe rules of D9, the item rules of D12, `toUnits` of D13, the history cursor of D14 and the notification title of D17), `services/shared.ts` (the permission constants, the refusals of D15, `toItemView`, the audit and signal helpers) and `repositories/shared.ts` (`lockItems` in `id` order, the item select, `holdersOf` with a scope) and `repositories/day.ts` (the screen's day of D11); verify the domain with unit tests (one pint at 12% is 560 ml; two Firfir are 4 injera, 20 g berbere and 40 g niter kibbeh; 200 ml gives "5 left" and "2 left"; −20 ml gives 0 left; 4,160 ml of a 750 ml bottle is 5 bottles and 410 ml; 30,200 to 29,640 under a 30,000 level is a crossing and 29,640 to 29,000 is not; an item with an untracked serve is never sold out; a foreign cursor is refused), and that `pnpm lint:depcruise` and `pnpm lint:layers` pass
- [x] 1.5 [backend] Add the ledger: `applyMovements` in `services/ledger.ts` with `repositories/ledger.ts` (lock, insert, `onHand` moved by the same amounts with before and after, the low-stock notification and its dismissal, `stock.changed`, and the sold out worked out again; design.md D1, D5, D8, D17), the shared `repositories/servings.ts` and `repositories/sold-out.ts` (servings left and the sold-out facts for given serves or items, or all), and `menu`'s `setStockSoldOut`, `lockServeForRecipe` and `bumpServeVersion` (design.md D5, D9; `setStockSoldOut` takes a context with no actor, for the job); verify with DB tests that after a mix of movements `onHand` equals the sum of the item's movements, that two concurrent calls on the same two items in opposite order both land, the "Keg runs low during service" and "Alert after a delivery and a second crossing" scenarios through direct calls, that `setStockSoldOut` never changes a `manual` reason (the "Sold out by hand stays sold out" scenario's write half), and that the menu cache is cleared after commit and not after a rollback
- [x] 1.6 [backend] Add the service hooks of design.md D2 (`ServiceHooks`, `NO_HOOKS`, the call sites in `markReady`, `counterServe` from `queued`, `addDraftItem` and `sendRound`), `createCore({ stockTracking })` returning `core.service`, the shared `apps/web/src/server/core.ts` used by `staff.ts` and `service.ts`, and `venueFlag` in `apps/web/src/server/feature-flags.ts` (design.md D10); verify that every existing service and staff test passes unchanged, and with fake hooks that ready calls `ticketPrepared` once with the ticket's lines, counter serve calls it from `queued` and not from `ready`, served calls it never, a hook that throws rolls the ticket back, `addDraftItem` refuses a serve the hook answers 0 for with `none_left`, `sendRound` refuses it as `unavailable`, and `venueFlag` ignores a role target
- [x] 1.7 [backend] Create `packages/api/src/modules/stock/` (`deps.ts`, `index.ts` at the end of `MODULES` after `requests`, every route of design.md D16 in its lane's file) and `apps/web/src/server/api/stock.ts` with the wiring files, add `requirePermissionInAnyScope` to `packages/api/src/middleware/principal.ts`, and leave the `stock-sync` job's slot in `platform.ts`; verify with API tests over the unwired routes that a waiter gets 403 for every route with an empty or bad body (the "Waiter tries the stock screen" and "Bad body from someone not allowed" scenarios), a bartender 403 for receive, count, manage and recipes, everyone 403 `module-off` while `stock` is off for them, and that the routes answer `unavailable` while their slot is `undefined`
- [ ] 1.8 [frontend] Declare `/stock` with a placeholder page and its `STAFF_SCREENS` entry, in the bartender's and kitchen's navigation and admin's Business setup (design.md D22); verify with a UI test that the bartender and kitchen see Stock, a waiter and a cashier do not, and with `stock` off it is hidden for admin too

## 2. FEATURE-0902 · Stock items (stock-control)

Depends on: FEATURE-0901.

- [ ] 2.1 [backend] Add add and edit with the fields of design.md D12 and the version check; verify the "Add a spirit", "Draft beer with line loss", "Duplicate name", "Duplicate of an archived item", "Station change once in use" and "Loss change audited" scenarios, and that an edit signals `stock.changed` on the item's station
- [ ] 2.2 [backend] Add archive and restore (design.md D12); verify the "Archive a discontinued spirit", "Archive an item still in a recipe" and "Restore an archived item" scenarios, that a retired serve's recipe does not block archiving, and that each is audited
- [ ] 2.3 [backend] Add the list and one item with the view of design.md D14 (the day and used and waste today of D11, `neverCounted`, the order); verify the "Kitchen opens stock", "Spirit on hand", "Low list first", "Bartender checks a bottle" and "Pour after midnight" scenarios with a fixed clock, that with no day open the last closed day is shown with its date, and that a bartender asking for `station=kitchen` gets 403 `out-of-scope`
- [ ] 2.4 [backend] Wire `GET /stock/items`, `GET /stock/items/{id}`, `POST /stock/items`, `PATCH /stock/items/{id}` and the archive and restore routes (design.md D16) with `Idempotency-Key` on the writes; verify the "Waiter tries the stock screen" scenario, that an unknown id is `not_found`, and that a replayed add answers its first result

## 3. FEATURE-0903 · Recipes (stock-usage)

Depends on: FEATURE-0901.

- [ ] 3.1 [backend] Add the recipe read of an item's serves with their components, servings left and versions (design.md D9); verify the "Single and double whisky" and "Dish with several ingredients" scenarios' read half
- [ ] 3.2 [backend] Add the recipe write with its rules, the serve's version bumped through `menu`, the audit entry and the signal (design.md D9, D17, D18); verify the "Single and double whisky", "Dish with several ingredients", "Station mismatch", "Archived stock item in a recipe" and "Pour size changed mid-shift" scenarios, a stock item twice, `serve_retired`, and `record_changed` for an old version
- [ ] 3.3 [backend] Work the item's sold out out again after a save (design.md D5); verify that giving the last untracked serve of an empty item a recipe sells it out, and that emptying a recipe makes the item available (the "Item with an untracked serve" scenario)
- [ ] 3.4 [backend] Wire `GET /stock/recipes` and `PUT /stock/recipes/{serveId}` (design.md D16); verify that a bartender gets 403 for a bad body, and that a replayed save answers its first result

## 4. FEATURE-0904 · Stock use by tickets and servings left (stock-usage)

Depends on: FEATURE-0901.

- [x] 4.1 [backend] Add `useForTicket` in `services/usage.ts`, the `ticketPrepared` hook (design.md D2, D3), with one `consume` row per stock item on the ticket's business day; verify the "Pint of draft with line loss", "Mixed kitchen ticket", "Untracked serve", "Bottle not entered as received" and "Venue opens without stock" scenarios through `core.service.markReady`, and that a pour after midnight belongs to the day still open
- [x] 4.2 [backend] Verify the "Ready then served", "Two devices mark the same ticket ready", "Counter serve" and "Bill voided after the drink was ready" scenarios with DB tests, two concurrent ready actions giving one success, one `record_changed` and one set of `consume` rows
- [x] 4.3 [backend] Add the `servingsLeft` hook and `servingsLeftFor` in `services/servings.ts` (design.md D4); verify the "Serve with none left" and "None left at send" scenarios' server half by calling the API with a stale screen's request, that 3 doubles with 2 left are added, and that with tracking off nothing is refused
- [x] 4.4 [backend] Wire `GET /stock/servings-left` on `menu.item.view` (design.md D4, D16); verify the "Last singles in the bottle" scenario as a waiter, that it answers `tracking: false` and no serves while tracking is off, that hidden items and retired serves are left out, and the "Last pour empties the bottle" and "Servings left update live" scenarios' server half (`stock.changed` on `floor` and `cashier` only when servings left changed, `menu.changed` on the sold out)
- [x] 4.5 [backend] Measure `markReady` for a 10-line kitchen ticket with and without the hook against the test database (design.md D20); verify the "Ready stays fast" scenario and record the times in the pull request

## 5. FEATURE-0905 · Deliveries, waste and counts (stock-control)

Depends on: FEATURE-0901.

- [ ] 5.1 [backend] Add receive in packs or units with its note (design.md D13); verify the "Case of beer delivered", "Delivery in base units" and "Delivery after an automatic sold out" scenarios, packs on an item with no pack size, an archived item, and the `stock.received` entry
- [ ] 5.2 [backend] Add waste in the item's scope with its reason (design.md D13); verify the "Dropped glass", "Waste without a reason" and "Bartender logs kitchen waste" scenarios, and that waste below the low level notifies once
- [ ] 5.3 [backend] Add count with `onHandSeen` (design.md D13); verify the "Count finds less than expected", "Count matches", "Count during service", "Wrong delivery entered" and "Count correction audited" scenarios, and that every count sets `countedAt`
- [ ] 5.4 [backend] Wire the receipts, waste and counts routes with `Idempotency-Key` (design.md D16); verify that a replayed delivery is recorded once, and that kitchen staff get 403 `out-of-scope` for bar waste after the body is read and 403 for receive before it

## 6. FEATURE-0906 · Item history (stock-control)

Depends on: FEATURE-0901.

- [ ] 6.1 [backend] Add the history with `balanceAfter`, the ticket's label, the actor and the business date, filtered by `kinds` (design.md D14); verify the "Ledger always matches on hand" scenario and that a `consume` row names its ticket
- [ ] 6.2 [backend] Add the paging of design.md D14; verify the "History pages" scenario (120 movements, three pages, none twice, none missed when several share one `at`), that `balanceAfter` is right on every page, and that a foreign cursor is 422 on `cursor`
- [ ] 6.3 [backend] Wire `GET /stock/items/{id}/movements` (design.md D16); verify that a bartender reading a kitchen item gets 403 `out-of-scope` and an unknown id is `not_found`

## 7. FEATURE-0907 · The `stock-sync` job (stock-usage)

Depends on: FEATURE-0901.

- [ ] 7.1 [backend] Add the sync of design.md D19 under its advisory lock; verify the "Stock tracking switched off" and "New serve on a sold-out item" scenarios, that switching tracking on sells out an item with nothing left, that a second run changes nothing, that a `manual` reason is never touched, and that two overlapping runs make one change
- [ ] 7.2 [backend] Register `stock-sync` from `apps/web/src/server/api/stock/sync.ts` with `venueFlag("stock")` (design.md D10, D19); verify through `/api/cron/stock-sync` that it answers its counts and writes `menu.available` entries with `actorLabel` "Stock"

## 8. FEATURE-0908 · The stock screen (stock-control)

Depends on: FEATURE-0902, FEATURE-0905, FEATURE-0906.

- [ ] 8.1 [frontend] Build `/stock` (design.md D22): search, the chips, the cards with packs, Low, Count needed, the loss and used and waste today with their day, the Bar and Kitchen switch for admin, and the never-counted warning; verify the "Kitchen opens stock", "Spirit on hand", "Low list first" and "Warning before the first count" scenarios with Playwright at 768 px and 375 px
- [ ] 8.2 [frontend] Add "Log waste", "Receive" and "Count" with their errors and the moved-since-read confirmation, and admin's item form with "Archive" and "Restore" (design.md D13, D22); verify the "Dropped glass", "Case of beer delivered", "Count finds less than expected", "Count during service", "Add a spirit" and "Archive an item still in a recipe" scenarios with Playwright
- [ ] 8.3 [frontend] Add the item sheet with its history, kind chips and "Load more" (design.md D14, D22), opened by the low-stock notification's link; verify the "Ledger always matches on hand" scenario and that the "Keg runs low during service" notification opens the item
- [ ] 8.4 [frontend] Refresh the screen live on `bar` or `kitchen` (design.md D17); verify the "Stock screen updates live" scenario with Playwright across two browsers (a ticket marked ready in one changes the stock in the other within 3 seconds)

## 9. FEATURE-0909 · Recipes on the menu item form (stock-usage)

Depends on: FEATURE-0903, FEATURE-0208 (8.1).

- [ ] 9.1 [frontend] Add the recipe section per serve to `/admin/menu`'s item form, for a holder of `stock.recipe.manage` (design.md D9, D22); verify the "Single and double whisky" and "Station mismatch" scenarios with Playwright at desktop width, and that with `stock` off the section is gone

## 10. FEATURE-0910 · Servings left on the ordering menus (stock-usage)

Depends on: FEATURE-0904, FEATURE-0205 (5.3), FEATURE-0306 (6.4).

- [ ] 10.1 [frontend] Show servings left on the orderable-menu component and disable "Add" at 0 (design.md D4, D22); verify the "Last singles in the bottle" and "Serve with none left" scenarios with Playwright at 375 px for a waiter, and the "Servings left update live" scenario across two browsers (a pour at the bar lowers the waiter's count within 3 seconds)

## 11. FEATURE-0911 · Demo stock

Depends on: FEATURE-0901.

- [ ] 11.1 [backend] Add the demo stock items, opening counts and recipes of design.md D23 in `apps/web/scripts/demo-stock.ts`, after every other step; verify on a fresh database that every CHECK of design.md D21 holds, each item's `onHand` equals its movements, Campari gives 4 Negronis and Johnnie Walker Black its singles, doubles and bottles, the other seeds' rows are what they were without it (menu items' sold out, tickets, bills, notifications, audit entries), a recipe an admin already set is not overwritten, a second run changes nothing, and it refuses to run in production

## 12. FEATURE-0912 · Finish and full check

Depends on: FEATURE-0902, FEATURE-0903, FEATURE-0904, FEATURE-0905, FEATURE-0906, FEATURE-0907, FEATURE-0908, FEATURE-0909, FEATURE-0910, FEATURE-0911.

- [ ] 12.1 [shared] Correct ARCH-003 (the `stock` module, `ServeComponent` moved from `menu`, the service hooks in `createCore()`), ARCH-004 §3 (the `/stock` routes), ARCH-005 §2 (the six permissions, `requirePermissionInAnyScope`, tracking by the venue's flag value), ARCH-006 §3, §6 and §7 (`stock.changed` and its topics, the `stock-sync` job, the stock audit actions), ARCH-007 (`/stock`, the recipe section, servings left) and ARCH-009 §3.7 (the new rules and columns, the rounding of design.md D3) for what this epic built; record under EPIC-03/D6 an amendment for the hooks that replace the call to `stock.useForTicket` (design.md D2), and under EPIC-02/D4 one for `menu.setStockSoldOut` (design.md D5); add the flag and the opening counts to `docs/deploy.md`; describe the demo stock in `docs/local-development.md`; and update `STATUS.md`
- [ ] 12.2 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm typecheck`, `pnpm test` (at concurrency 1, with Redis off and on, and with the `stock` flag on and off) and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-stock` after review, so its specs move into `openspec/specs/`.
- Update the epic 9 status in `openspec/roadmap.md`.
