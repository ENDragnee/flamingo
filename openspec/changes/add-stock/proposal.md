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

- `add-staff-access` (roles, audit log, live updates)
- `add-menu-and-venue` (menu items, serves, sold out)
- `add-table-service` (tickets reaching ready or served)

It can be built in parallel with `add-bill-payment` and `add-lounge-reservations` once `add-table-service` is done.

## Impact

- Uses the `StockItem`, `StockMovement` and `ServeComponent` tables already in the schema. Adds one partial unique index so a ticket uses each stock item only once.
- New `stock` module in `@waldo/core`. The `service` module calls it when a ticket becomes ready or served.
- New screens: Stock (admin, bartender, kitchen), and a recipe section on the admin menu item form.
- The waiter and bartender menus show servings left for tracked serves.

## Open Questions

- Is stock part of v1, or switched on after opening? The brief said not in v1; the v2 prototype has it. The `stock` flag lets either answer work.
- Should cashiers see stock? The v2 prototype shows it only to admin, the bartender and the kitchen.
- Ticket cancellation and remakes are not in `add-table-service`'s specs yet. When they are added, should a cancelled ticket give its stock back, and should a remake use stock again? The ledger already has a `reverse` movement for this.
- Should the bar track open and sealed bottles separately, as the v2 prototype did? This epic keeps one running total per stock item (see design.md D6).
