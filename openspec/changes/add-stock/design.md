# Design

## Context

- The architecture is in `docs/architecture/` and the data model in ARCH-009 §3.7. The schema already in `packages/db` holds `StockItem`, `StockMovement` (append-only trigger `stock_movement_append_only`, CHECK `stock_movement_reason`) and `ServeComponent` (CHECK `serve_component_positive`). `MenuItem.soldOutReason` already has the `out_of_stock` value, and `NotificationKind` already has `low_stock`.
- The behavior comes from the v2 prototype (`idea-board/v2/js/app.js`: `S.stock`, `draw`, `pour`, `leftOf`, `stockV`). The prototype tracked open and sealed packs separately and clamped stock at zero. This design keeps one running total and lets it go below zero (D6, D7).
- `add-table-service` owns tickets. Its design moves a ticket to `ready` (or straight to `served` at the bar counter) in one transaction. Stock use joins that transaction.
- The capability catalog already sketches `stock.receive` with `flag: "stock"` (ARCH-005). Feature flags are stored and evaluated per caller (DEC-0026); `stock` is declared off by default.

## Goals / Non-Goals

**Goals:**
- A stock ledger whose total always equals the amount on hand, enforced inside one transaction.
- Stock use that happens exactly once per ticket, even under retries and races.
- Servings left and automatic sold out that never fight a manual sold out.
- The whole epic switched on or off by one flag, with no effect on service when off.

**Non-Goals:**
- Purchase orders, suppliers, costs or stock value in ETB.
- Separate tracking of open and sealed bottles or kegs.
- Giving stock back when a ticket is cancelled or remade. Those ticket actions are not specified yet (see Open Questions).
- Stock reports over a date range. Epic 7 (`add-reporting`) can add them on top of the ledger.

## Decisions

### D1. One `stock` module that owns the ledger
- `packages/core/src/stock/` owns `StockItem`, `StockMovement` and `ServeComponent`. Every change goes through one function, `recordMovement(tx, { stockItemId, kind, quantity, reason?, ticketId? })`, which inserts the movement and runs `UPDATE "StockItem" SET "onHand" = "onHand" + $q` in the same transaction.
- No other code writes `onHand`. A unit test seeds movements and checks `onHand = SUM(quantity)`. A nightly `cleanup` check (ARCH-006 §6) logs any item where they differ.
- `businessDayId` on each movement is the open business day, so "used today" is one indexed sum.
- **Alternative:** compute on hand from the ledger on every read. Always right, but the waiter menu needs servings left for every tracked serve on every refetch, and a cached column keeps that one join.

### D2. Use stock inside the ticket's transaction
- `service.markReady` and `service.serveAtCounter` (epic 3) call `stock.useForTicket(ctx, { ticketId, lines: [{ serveId, quantity }] })` through `stock/index.ts`, inside the same transaction client. `service` passes the lines, so `stock` never imports `service` and no module cycle forms.
- A new partial unique index makes "once per ticket" a database rule:

  ```sql
  CREATE UNIQUE INDEX stock_movement_consume_once
    ON "StockMovement" ("ticketId", "stockItemId") WHERE kind = 'consume';
  ```

  The ticket's own conditional update (`… WHERE status IN ('queued','preparing')`) already stops a second ready; the index is the backstop if a later change adds a path that forgets it.
- When the `stock` flag is off, `useForTicket` returns at once.
- **Alternative:** use stock when the round is approved. Rejected: the v2 prototype and the data model use stock when the drink is poured, and an approved ticket can still wait on hold.

### D3. Amount used, in integers
- Per ticket line and component: `ceil(component.quantity × line.quantity × (10000 + lossBp) / 10000)`, in base units. Rounding up once per line keeps a 12% loss on one 500 ml pint at 560 ml, and never loses a fraction over a shift.
- `lossBp` is basis points (1200 = 12%), as in the schema. The admin form takes a percentage.
- Movements of several lines that hit the same stock item on one ticket are summed into one `consume` row per stock item, which is what the unique index in D2 expects.

### D4. Servings left, computed on read
- For a serve with components: `min over components of floor(max(onHand, 0) / perServing)`, with `perServing = ceil(quantity × (10000 + lossBp) / 10000)`. A serve without components returns `null` (not tracked).
- One SQL query in `stock/infrastructure` returns servings left for every tracked serve. The menu read model (epic 2) joins it when the flag is on.
- The add-to-round use case (epic 3) refuses a serve with 0 left, so the rule holds even if a stale screen shows the button.

### D5. Automatic sold out next to the manual one
- After any movement, `stock` recomputes the items whose serves use the touched stock items, in the same transaction:
  - every serve tracked and every serve at 0 left, and `soldOutReason IS NULL` → set `out_of_stock`;
  - `soldOutReason = 'out_of_stock'` and some serve can be made → set `NULL`.
- A `manual` reason is never touched, so staff always win. Both writes are conditional updates on the current reason.
- Each change writes an audit entry (`menu.sold-out` / `menu.available`) with `actorLabel` "Stock", and publishes the same `menu` signal and `menu` cache tag revalidation that a manual change does.

### D6. One running total per stock item
- The v2 prototype kept `open` (ml left in the open bottle) and `full` (sealed bottles). This design keeps only `onHand` in base units, and shows packs as `floor(onHand / packSize)` plus the remainder.
- A whole-bottle serve is a 750 ml recipe line like any other.
- **Trade-off:** the system cannot tell "5 sealed bottles" from "6 half-empty ones". For one venue with a weekly count that is acceptable, and it avoids a second balance that would have to stay in step with the ledger.

### D7. Below zero is allowed and flagged
- There is no `onHand >= 0` CHECK. Service never waits on the stock record (spec "Stock never blocks service"). Below zero almost always means a delivery was not entered.
- The stock screen shows "Count needed" when `onHand < 0`, and the admin Today screen counts those items.

### D8. Low-stock alerts on the crossing only
- `recordMovement` compares on hand before and after. Only a downward crossing of `lowAt` creates `Notification(kind = low_stock)` rows for admin and the station's active staff (bartenders for bar, kitchen for kitchen), and publishes on `user:{id}`.
- A rise above `lowAt` does nothing. The next downward crossing alerts again. That gives "once until it rises above the level again" without storing an extra flag.

### D9. Recipes on the serve form
- The admin menu item form (epic 2) gets a recipe section per serve when the flag is on. Saving replaces the serve's `ServeComponent` rows and bumps `MenuServe.version`, using the conditional-write helper.
- The use case refuses a stock item from another station, and archived stock items.
- A recipe change writes an audit entry (`menu.recipe-changed`) with before and after.

### D10. Capabilities and screens
- New capability keys, all with `flag: "stock"`: `stock.view:bar`, `stock.view:kitchen` (bartender, kitchen; admin through `*`), `stock.waste:bar`, `stock.waste:kitchen`, `stock.receive`, `stock.count`, `stock.manage`, `menu.recipe` (admin).
- Screen `/stock` under `(staff)`, shown to admin, bartender and kitchen. Its filter chips (All, Low, and the stock item kinds) follow the v2 prototype.
- API: `GET /api/v1/stock?station=`, `POST /api/v1/stock`, `PATCH /api/v1/stock/{id}`, `POST /api/v1/stock/{id}/archive`, `POST /api/v1/stock/{id}/receipts`, `/waste`, `/counts`, `GET /api/v1/stock/{id}/movements`, `PUT /api/v1/menu/serves/{id}/recipe`.
- Realtime: a `stock` signal on the `bar` or `kitchen` topic and on `admin` after each movement.

## Risks / Trade-offs

- **[Recipes drift from what the bar actually pours]** → Counts show the difference as a correction with a reason; the "used today" and waste figures make drift visible. Reports in epic 7 can compare corrections over time.
- **[Stock use slows down marking a ticket ready]** → One ticket touches a handful of stock items, all by primary key, inside a transaction that already exists. Test the ready action with a 10-line ticket against the 3-second live-update budget.
- **[Automatic sold out surprises the bartender]** → It is audited with the stock item that ran out, it appears in the sold-out list like a manual one, and a delivery reverses it.
- **[Flag switched on mid-service with no deliveries entered]** → Every tracked serve shows 0 left and comes off the menu. The deploy guide says: enter opening counts for every item before switching the flag on. Task 8.2 adds a warning on the stock screen when tracked items have never been counted.

## Migration Plan

1. Add a migration with the `stock_movement_consume_once` index. All other tables and constraints are in the `init` migration already.
2. Deploy with `stock` off. Admin enters stock items and recipes, then records an opening count for each item.
3. Switch the flag on. Rollback is switching it off: service keeps working and the ledger stays.

## Open Questions

- The four questions in `proposal.md` (v1 or later, cashier access, cancel and remake, open versus sealed).
- Should a count be allowed only after day close, so "used today" is not mixed with a mid-service count? This design allows a count at any time.
