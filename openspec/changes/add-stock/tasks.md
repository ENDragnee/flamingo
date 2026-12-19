# Tasks

## 1. FEATURE-0901 · Schema and flag

- [ ] 1.1 [backend] Check that `StockItem`, `StockMovement` and `ServeComponent` in `packages/db` match ARCH-009 §3.7, and that the `init` migration has `stock_movement_reason`, `serve_component_positive` and the `stock_movement_append_only` trigger; verify with a DB test that UPDATE and DELETE on `StockMovement` fail
- [ ] 1.2 [backend] Add a migration with the partial unique index `stock_movement_consume_once` from design.md D2; verify a second `consume` row for the same ticket and stock item fails
- [ ] 1.3 [backend] Add the `stock` feature flag and the capability keys from design.md D10 to `@waldo/capabilities`, granted to admin, bartender and kitchen by station; verify with a unit test that a waiter and a cashier have none of them and that every key is refused while the flag is off

## 2. FEATURE-0902 · Stock ledger (stock-control)

Depends on: FEATURE-0901.

- [ ] 2.1 [backend] Add the `stock` module in `@waldo/core` with `recordMovement(tx, …)` as in design.md D1; verify with a DB test that after a mix of movements `onHand` equals the sum of the item's movements
- [ ] 2.2 [backend] Set `businessDayId` from the open business day on every movement; verify a movement made after midnight but before day close belongs to the open day
- [ ] 2.3 [backend] Add the low-stock crossing from design.md D8 (notifications to admin and the station's active staff, `user:{id}` signal); verify one alert on the downward crossing, none on a further drop, and a new alert after a delivery and a second crossing

## 3. FEATURE-0903 · Stock items (stock-control)

Depends on: FEATURE-0902.

- [ ] 3.1 [backend] Add the use cases and API routes to add and edit stock items (name, station, unit, pack size and name, low level, loss %), with the version check and a unique name; verify the duplicate-name scenario
- [ ] 3.2 [backend] Add archive, refused while any live serve's recipe uses the item; verify both archive scenarios
- [ ] 3.3 [backend] Write audit entries for waste, count corrections and loss-percentage changes; verify each scenario writes an entry with the reason

## 4. FEATURE-0904 · Recipes (stock-usage)

Depends on: FEATURE-0903.

- [ ] 4.1 [backend] Add `PUT /api/v1/menu/serves/{id}/recipe` replacing the serve's components, with the version check, the same-station rule and the archived-item rule; verify the station-mismatch scenario
- [ ] 4.2 [frontend] Add the recipe section to the admin menu item form, shown only when the flag is on; verify at desktop width with Playwright that a whisky with Single 40 ml and Double 80 ml saves
- [ ] 4.3 [backend] Audit recipe changes (`menu.recipe-changed`) with before and after; verify a changed pour size records both values

## 5. FEATURE-0905 · Stock use by tickets (stock-usage)

Depends on: FEATURE-0904.

- [ ] 5.1 [backend] Add `stock.useForTicket(ctx, { ticketId, lines })` with the integer amounts from design.md D3, one `consume` row per stock item; verify the pint-with-loss (560 ml) and two-Firfir scenarios with unit tests on the domain function
- [ ] 5.2 [backend] Call it from epic 3's ready and counter-serve use cases inside their transaction; verify with a DB test that two concurrent ready actions on one ticket give one success, one "This record was already handled", and one set of `consume` rows
- [ ] 5.3 [backend] Verify that ready followed by served uses stock once, that an untracked serve uses none, and that with the flag off no movement is written
- [ ] 5.4 [backend] Verify the below-zero scenario: the ticket becomes ready, on hand goes negative, and the stock query reports "Count needed"

## 6. FEATURE-0906 · Servings left and sold out (stock-usage)

Depends on: FEATURE-0905.

- [ ] 6.1 [backend] Add the servings-left query from design.md D4 and join it into the menu read model when the flag is on; verify the "5 left / 2 left" scenario
- [ ] 6.2 [backend] Refuse adding a serve with 0 left in epic 3's add-to-round use case; verify by calling the API directly with a stale screen's request
- [ ] 6.3 [backend] Add the automatic sold out and its reversal from design.md D5, with audit entries and the `menu` signal and cache tag; verify the Campari scenarios, including that a manual sold out stays after a delivery
- [ ] 6.4 [frontend] Show servings left on the waiter (375 px) and bartender menus; verify at phone width that a serve with none left has its add button disabled

## 7. FEATURE-0907 · Deliveries, waste and counts (stock-control)

Depends on: FEATURE-0903.

- [ ] 7.1 [backend] Add receive (admin), in packs or base units; verify the case-of-24 scenario
- [ ] 7.2 [backend] Add waste (admin any item, bartender bar, kitchen kitchen), reason required; verify the dropped-glass and missing-reason scenarios and that a bartender cannot log kitchen waste
- [ ] 7.3 [backend] Add count (admin), recording the difference as `count_adjust` with a required reason and nothing when it matches; verify both count scenarios
- [ ] 7.4 [backend] Add the item history query, listing movements with their running total; verify the entries add up to on hand
- [ ] 7.5 [frontend] Add the read-only item history view; verify at tablet width that it lists the movements from 7.4

## 8. FEATURE-0908 · Stock screen

Depends on: FEATURE-0906, FEATURE-0907.

- [ ] 8.1 [frontend] Add `/stock` for admin, bartender and kitchen: search, All / Low / kind chips, low items first, packs plus remainder, "used today · waste today"; verify at tablet width (768 px) and that kitchen staff see only kitchen items
- [ ] 8.2 [frontend] Show a warning on the stock screen when tracked items have never been counted; verify it disappears after an opening count
- [ ] 8.3 [backend] Publish the `stock` signal after each movement; verify with the in-memory realtime that a pour publishes it once
- [ ] 8.4 [frontend] Refresh the stock screen with `useLive`; verify with two browser contexts that a pour shows on another stock screen within 3 seconds, and that "Count needed" shows below zero

## 9. FEATURE-0909 · Seed data and finish

Depends on: FEATURE-0908.

- [ ] 9.1 [backend] Extend `pnpm db:seed` with the v2 prototype's bar and kitchen stock items and recipes (`S.stock`, `KRX` in `idea-board/v2/js/app.js`); verify the seeded menu shows servings left for whisky, draft and Firfir
- [ ] 9.2 [backend] Add the flag and the opening-count step to `docs/deploy.md`; verify by following it on a fresh database
- [ ] 9.3 [shared] Run `pnpm lint`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-stock` after review, so its specs move into `openspec/specs/`.
- Update the epic status in `openspec/roadmap.md`.
