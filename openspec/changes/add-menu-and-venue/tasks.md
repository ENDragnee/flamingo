# Tasks

## 1. FEATURE-0201 · Schema and capabilities

- [x] 1.1 [backend] Check that `MenuCategory`, `MenuItem`, `MenuServe`, `Section` and `DiningTable` in `packages/db` match ARCH-009 §3.2–3.3, and that the `init` migration has `menu_serve_price_positive`, `dining_table_label_live` and `dining_table_seats`; verify with DB tests that a zero price, zero seats and a second live "v1" label all fail
- [x] 1.2 [backend] Add the migration from design.md D8 (`Section.removedAt`, `section_name_live` instead of `Section_name_key`) and update `floor.prisma`; verify `prisma validate` passes and a removed section's name can be reused
- [x] 1.3 [backend] Add the permissions from design.md D1 to `PERMISSIONS` in `@waldo/capabilities`, their grants to `SYSTEM_ROLES`, and a migration that grants them to the system roles; verify with a unit test that a bartender has `menu.item.mark-sold-out` in scope `bar` and not in scope `kitchen`, and that only admin has `menu.item.manage`, `venue.table.manage` and `venue.table.assign`
- [x] 1.4 [backend] Add `menu.ts` and `venue.ts` contracts in `@waldo/contracts` (santim as integers, ids as UUIDs) and regenerate the client with `pnpm api:contract`; verify `pnpm api:contract:check` passes

## 2. FEATURE-0202 · Categories (menu-catalog)

Depends on: FEATURE-0201.

- [x] 2.1 [backend] Add the `menu` module with add and rename category, with a unique name and the version check; verify a duplicate name is refused
- [x] 2.2 [backend] Add one-level nesting with the domain checks from design.md D3; verify the sub-category and "too deep" scenarios
- [x] 2.3 [backend] Add reorder of a sibling group in one transaction; verify the reorder scenario through the orderable-menu query

## 3. FEATURE-0203 · Items, serves and prices (menu-catalog)

Depends on: FEATURE-0202.

- [x] 3.1 [backend] Add create and edit item (name, category, station, description, tags) with at least one serve; an item created with only a price gets one "Regular" serve; verify the "Add a drink" and "Missing station" scenarios
- [x] 3.2 [backend] Add serves: add, rename, reorder, retire (never the last live serve); verify the whisky-with-three-serves scenario and that retiring the last serve is refused
- [x] 3.3 [backend] Add price change on a serve with the version check and a `menu.price-changed` audit entry holding the old and new price; verify the entry and that two concurrent edits give one "This record was already handled"
- [x] 3.4 [backend] Parse ETB input with `parseEtb()` and refuse zero, negative and sub-santim amounts at the contract; verify "350" stores 35000, "350.5" and "350.50" store 35050, and "0" and "350.555" are refused

## 4. FEATURE-0204 · Sold out, hide and delete (menu-catalog)

Depends on: FEATURE-0203.

- [x] 4.1 [backend] Add mark sold out and available (`manual` reason only), checking the item's station against the caller's grant, with audit entries; verify the "Kitchen runs out" and "Bartender and a kitchen item" scenarios
- [x] 4.2 [backend] Add hide and unhide; verify a hidden item is missing from the orderable menu but still shown in the admin list
- [x] 4.3 [backend] Add delete with the foreign-key mapping from design.md D4; verify with a DB test that an item on a past bill is refused with the "Hide from menu" offer and an item never ordered is deleted

## 5. FEATURE-0205 · Orderable menu and live updates

Depends on: FEATURE-0204.

- [ ] 5.1 [backend] Add `menu.listOrderable(ctx)` (categories in order, nested once, items with live serves, sold out applied, hidden removed) and `GET /api/v1/menu`; verify a waiter's session gets it and a housekeeping session is refused
- [ ] 5.2 [backend] Publish `menu.changed` after every menu write on the topics in design.md D5, and add the `onEvents` callback in `createApiHandler` that calls `revalidateTag("menu")`; verify with two browser contexts that a sold-out item shows on another screen within 3 seconds
- [ ] 5.3 [frontend] Add the shared orderable-menu component in `apps/web/src/features/menu/` with serve choice when an item has several serves; verify at phone width (375 px) that a one-serve item adds in one tap and a three-serve item asks for the serve

## 6. FEATURE-0206 · Sections and tables (venue-layout)

Depends on: FEATURE-0201.

- [ ] 6.1 [backend] Add the `venue` module with add, rename, reorder and remove section (soft, refused while it has live tables); verify the "Remove a section with tables" scenario
- [ ] 6.2 [backend] Add create table (label, section, seats) with a random `qrCode` from design.md D7, and edit and move with the version check; verify the duplicate-label scenario and that two tables never share a `qrCode`
- [ ] 6.3 [backend] Add remove table, refused with an open bill or a reservation that has not ended; verify the "Remove an occupied table" scenario with a bill and with a future reservation inserted by test factories

## 7. FEATURE-0207 · Waiter assignment (venue-layout)

Depends on: FEATURE-0206.

- [ ] 7.1 [backend] Add assign and unassign, accepting only an active waiter; verify assigning a cashier or a deactivated waiter is refused
- [ ] 7.2 [backend] Add "Share evenly" as in design.md D9, in one transaction with one audit entry; verify the two-waiters-six-tables scenario, a seven-table split of 4 and 3, and refusal with no active waiters
- [ ] 7.3 [backend] Add `staff.onWaiterRoleLost` and register `venue.unassignWaiter` in `createCore()` (design.md D10); verify the "Waiter deactivated" and "Waiter becomes a cashier" scenarios, and that a failed staff change leaves the assignment in place

## 8. FEATURE-0208 · Screens

Depends on: FEATURE-0205, FEATURE-0207.

- [ ] 8.1 [frontend] Add `/admin/menu` (categories, item list with search and category chips, item form with serves and prices); verify at desktop width (1280 px) with Playwright that admin adds the Mojito and changes a price
- [ ] 8.2 [frontend] Add `/admin/tables` (sections with their tables, assigned waiter, "Share evenly", disabled remove for occupied tables); verify at desktop width
- [ ] 8.3 [frontend] Add the sold-out list to the station screens and the cashier screen, filtered by the role's grants; verify at tablet width (768 px) that kitchen staff see only kitchen items

## 9. FEATURE-0209 · Seed data and finish

Depends on: FEATURE-0208.

- [ ] 9.1 [backend] Extend `pnpm db:seed` with the v2 prototype's categories, items, serves, sections and 15 tables (screens follow v4, DEC-0031, but the demo menu is v2's); verify running it twice does not duplicate rows
- [ ] 9.2 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-menu-and-venue` after review, so its specs move into `openspec/specs/`.
- Update the epic 2 status in `openspec/roadmap.md`.
