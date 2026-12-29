# Proposal

## Why

The bar runs on measured pours: a single whisky is 40 ml of a 750 ml bottle, a pint of draft loses about 12% to foam and line cleaning, and a keg empties without anyone counting. The kitchen runs out of injera or beef in the middle of service and only finds out when a waiter's order is rejected. Today nobody can say how much stock is left, what was used, or what was thrown away.

The v2 prototype (`idea-board/v2/`) showed a stock screen for the bartender, the kitchen and admin: every pour and every dish takes its measure off stock, a drink that can no longer be poured comes off the menu by itself, and a delivery puts it back. The draft schema already holds the stock tables (`StockItem`, `StockMovement`, `ServeComponent`). This epic turns that into requirements.

The original brief (`idea-board/requirements.md`) listed "Inventory and stock counts" as not in v1. This epic is built behind the `stock` feature flag, so the venue can open without it and switch it on when it is ready.

## What Changes

- Admin keeps a list of stock items for the bar and the kitchen, each with a base unit (ml, g or piece), a pack size (a 750 ml bottle, a 50 L keg, a case of 24), a low-stock level and an optional loss percentage.
- Admin sets a recipe for each serve of a menu item: what stock one serve uses.
- When a ticket is ready, or served at the bar counter in one step, its stock is used automatically.
- Waiters and bartenders see how many of each tracked serve can still be made. When none can be made, the item comes off the menu by itself; a delivery puts it back.
- Admin records deliveries and physical counts. Bartenders and kitchen staff log waste with a reason.
- Every stock change is kept in a permanent ledger. Low stock alerts the station that uses it.

## Capabilities

### New Capabilities

- `stock-control`: stock items, packs and units, deliveries, waste, counts, low-stock alerts and the stock ledger
- `stock-usage`: recipes per serve, stock used by tickets, servings left, and automatic sold out

### Modified Capabilities

- None. The automatic sold out adds to the manual sold out in `add-menu-and-venue` (menu-catalog) and never overrides it.

## Depends On

- `add-staff-access` (roles, audit log, live updates, notifications)
- `add-menu-and-venue` (menu items, serves, sold out, the orderable menu)
- `add-table-service` (tickets reaching ready or served, drafts and send)
- `add-bill-payment` (a void cancels ready tickets)
- `add-reporting` (the audit log's `stock` group) and `add-public-site` (the public menu's cache, cleared with the orderable menu's)
- `add-module-layering` (the module layout, DEC-0044)

## Impact

- Uses the `StockItem`, `StockMovement` and `ServeComponent` tables already in the schema. One migration adds a partial unique index so a ticket uses each stock item only once, CHECKs on movements and items, two columns (`category`, `countedAt`) and an index for the day's figures; another grants the permissions.
- New `stock` module in `@waldo/core` and `@waldo/api`. `service` reaches it only through hooks that `createCore()` wires, and `menu` gains three exports for recipes and the automatic sold out.
- A `stock-sync` job every minute keeps the automatic sold out in step with the flag and the menu.
- New screens: Stock (admin, bartender, kitchen), a recipe section on the admin menu item form, and servings left on the ordering menus.

## Open Questions

- Is stock part of v1, or switched on after opening (Q-07)? Ticket cancellation and remakes (Q-09)? The design's Open Questions list these and the rest, each with the default the design uses.
