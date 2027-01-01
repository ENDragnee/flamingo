# Design

## Context

- This epic keeps the bar's and the kitchen's stock: stock items, a recipe per serve, the stock a ticket uses, servings left with automatic sold out, deliveries, waste and counts. It reads the menu of EPIC-02 (items, serves and the manual sold out, EPIC-02/D4; the orderable menu and its cache, EPIC-02/D5), hooks into EPIC-03's ticket transitions (EPIC-03/D6), dates its movements by the business day (EPIC-03/D2) and notifies through `staff`'s notifier (EPIC-03/D7).
- What exists: the `init` migration already has `StockItem` (unique `name` as `citext`, `station`, `unit` `ml | g | piece`, `packSize`, `packLabel`, `onHand`, `lowAt`, `lossBp`, `archivedAt`, `version`), `StockMovement` (`BigInt` id, `kind` `receive | consume | waste | count_adjust | reverse`, signed `quantity`, `reason`, `ticketId`, `actorId`, `businessDayId`, `at`; indexes `(stockItemId, at)` and `(ticketId)`; CHECK `stock_movement_reason`; trigger `stock_movement_append_only`; `UPDATE` and `DELETE` revoked from `flamingo_app`) and `ServeComponent` (`(serveId, stockItemId)`, CHECK `serve_component_positive`, index `(stockItemId)`), all as ARCH-009 §3.7 describes. `MenuItem.soldOutReason` has `out_of_stock`, `NotificationKind` has `low_stock`, the audit vocabulary has `stock.wasted`, the entity type `stock-item`, `menu.recipe-changed` (in `menu`) and a `stock` group in `AUDIT_ACTION_GROUPS` (EPIC-07/D13). `stock` is a switchable module behind the `stock` flag, default **off** (ARCH-003, ARCH-005 §2; `MODULES`, `FEATURE_FLAGS`), with no permission, no core module and no API module yet. `markReady` and `counterServe` carry a comment where stock use plugs in.
- Q-07 (stock in v1, or switched on after opening) is open; the flag lets either answer work, and this design uses its proposed default: built now, off until the venue has entered its opening counts (Open Questions). Q-09 (hold, chase, remake and cancel) is open too; this design gives no stock back (D2, Open Questions).
- The behaviour comes from the v2 prototype (`idea-board/v2/js/app.js`: `S.stock`, `KRX`, `leftOf`, `stockV`, `recv`); screens follow the v4 prototype where it has them (DEC-0031) and v2 where only it does.
- This design replaces the first one, written before EPIC-11's layout (DEC-0044) and before the plan format of EPIC-07 and EPIC-08. Building has not started, so D1 to D10 are rewritten in place; each says what changed. EPIC-05's to EPIC-08's lanes departed from their plans where the plan left a gap (their amendments): a permission checked after the body was read (EPIC-06/D19, second amendment), routes declared late (EPIC-07/D2's amendment), conflict and validation reasons left unnamed (EPIC-06/D8, D18), paging (EPIC-06/D21), "today" (EPIC-05/D11, EPIC-06/D3) and a seed's rows (EPIC-06/D27). This design settles each up front: permissions in middleware before the body (D10), every route declared by the base (D16), every refusal named (D15), paging (D14), dates (D11), signals and audit (D17, D18), and the seed (D23).

## Goals / Non-Goals

**Goals:**

- A stock ledger whose movements always add up to each item's amount on hand, written by one function inside one transaction.
- Stock used exactly once per ticket, in the ticket's own transaction, without `service` importing `stock`.
- Servings left on the ordering menus and an automatic sold out that never fights a manual one.
- Deliveries, waste and counts, with low-stock alerts to the station that uses the item.
- The whole epic switched on and off by the `stock` flag, with no effect on service while it is off.

**Non-Goals:**

- Purchase orders, suppliers, costs and stock value in ETB.
- Separate tracking of open and sealed bottles or kegs (D6).
- Giving stock back when a ticket is cancelled or remade (Q-09; D2).
- Stock reports over a date range (EPIC-07's Non-Goals); the item history (D14) is the only view over time.
- Par levels and suggested orders (v2's `par` becomes the low-stock level only, D23).

## Decisions

### D1. The `stock` module and its layout

- **`stock` owns `StockItem`, `StockMovement` and `ServeComponent`.** ARCH-003 lists `ServeComponent` under `menu`; it moves to `stock`, since only stock reads and writes recipes, and FEATURE-0912 corrects ARCH-003. `menu` keeps `MenuItem` and `MenuServe`, and the item's `soldOutReason` is written only by `menu`, through the export of D5.
- **Layout** (DEC-0044): `packages/core/src/stock/` with `domain/`, `services/`, `repositories/` and `index.ts`, served as `@waldo/core/stock`; `packages/api/src/modules/stock/` with `deps.ts`, `index.ts` and one route file per lane in `routes/`; `apps/web/src/server/api/stock.ts` with one wiring file per lane in `apps/web/src/server/api/stock/`, so parallel lanes edit no shared file (as EPIC-06/D1). `stock` goes at the end of `MODULES` in `packages/api/src/app.ts`, after `requests`, so the OpenAPI document keeps its order (ARCH-004 §3.1).
- **One writer of `onHand`.** Every movement goes through `applyMovements(ctx, tx, movements)` in `services/ledger.ts` (the base's, D2 to D8): it locks the items, inserts the rows, moves `onHand` by the same amounts, and then does what follows a movement (low stock, signals, sold out). No other code writes `onHand`. A DB test checks `onHand = Σ quantity` after a mix of movements, and the item history shows it (D14).
- **Who calls whom.** `stock` calls `menu` (`lockServeForRecipe`, `bumpServeVersion`, `setStockSoldOut`, D5, D9), `settings` (`openDayOf`, D11) and `staff` (`notifier`, D8) through their `index.ts`. `service` reaches stock only through hooks that `createCore()` wires (D2), so `service` never imports `stock`; no module imports `stock`.
- **Lock order** inside one transaction: the ticket (EPIC-03's own conditional update) first, then the stock items `FOR UPDATE` in ascending `id`, then the menu items `FOR UPDATE` in ascending `id` (D5). Two tickets touching the same bottles therefore queue, never deadlock.
- `domain/` holds: the amounts (D3), servings left (D4), the sold-out verdict (D5), packs and the remainder (D6), the low-stock crossing (D8), the recipe rules (D9), the item rules (D12), the quantity input (D13), the history cursor (D14) and the notification title (D17).
- *Changed from the first design:* the layout is DEC-0044's; `recordMovement` became `applyMovements`, which takes several items at once and owns the follow-up; `ServeComponent` moves from `menu` to `stock`; the nightly consistency check is dropped, since the database refuses every edit of a movement and the DB test covers the sum.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0901 (PR #125):* `ServeComponent` is declared in `stock.prisma` (no SQL change). `setStockSoldOut` takes each change's `reason` (the audit entry's, such as "Stock ran out: Campari") and a `cause` (`movement`, `recipe` or `sync`, in `metadata.cause`). `applyMovements` reads the tracking itself through `LedgerCtx.stockTracking`: while it is off a movement still moves `onHand` and raises or dismisses low stock, but works out no sold out and signals neither `floor` nor `cashier`. No movement bumps the item's `version`; a count does (D13). `soldOutRows` and `servingRows` now combine their scope with their own filter, which they had replaced.
- *2026-12-29, FEATURE-0903 (PR #130):* the lock order is stock items, then the menu item, then the serve, the order of the ticket ledger and `menu.retireServe`: `lockServeForRecipe` now locks the menu item before the serve, and a recipe save reads the serve's recipe unlocked, locks its stock items and the new ones, then the serve, and answers `record_changed` if the recipe changed in between. A recipe save and a retire of another serve of the same item no longer deadlock.
- *2027-01-01, FEATURE-0912 (12.1):* `stock` does not call `settings`: it reads the open and the last closed business day itself (`repositories/day.ts`), for a movement's day and the screen's (D11). From `service` it imports `ticketLabel` (D14) and the `PreparedTicket` type, which `service` declares; only the `servingsLeft` hook's type is `stock`'s own (D2's amendment).

### D2. Stock use joins the ticket's transaction through hooks

- **When:** a ticket uses its stock on the transition that first sets its `readyAt`: `markReady` (`queued → ready`) and `counterServe` from `queued` (`queued → served`). `counterServe` from `ready` uses nothing, because the ticket already did when it became ready; a later `served` uses nothing (spec "Ready then served"). This is EPIC-03/D6's ready, and any ticket state added later (Q-09) that reaches ready goes through the same hook.
- **How, without `service` importing `stock`** (as EPIC-02/D10 did for `staff`): `service` gains `ServiceHooks` in `packages/core/src/service/services/hooks.ts` (the base's):

  ```ts
  interface ServiceHooks {
    /** Inside the ticket's transaction, right after its conditional update. */
    ticketPrepared?(ctx: Ctx, tx: Tx, ticket: PreparedTicket): Promise<void>;
    /** Servings left for these serves; a serve not in the answer is not tracked. */
    servingsLeft?(
      tx: Tx,
      serveIds: readonly string[],
    ): Promise<ReadonlyMap<string, number>>;
  }
  interface PreparedTicket {
    id: string;
    station: "bar" | "kitchen";
    businessDayId: string;
    lines: readonly { serveId: string; quantity: number }[];
  }
  ```

  `markReady`, `counterServe`, `addDraftItem` and `sendRound` take `hooks` as their second argument (`NO_HOOKS` by default, so their tests stay as they are). `createCore({ stockTracking })` builds stock's hooks and returns `core.service.markReady`, `counterServe`, `addDraftItem` and `sendRound` bound to them, beside `core.staff`; the app's `apps/web/src/server/api/service.ts` calls those four through `core` (one shared `core` in `apps/web/src/server/core.ts`, which `staff.ts` uses too). `service` passes the ticket's lines from its own read, so `stock` never reads `RoundItem`.

- **Stock's hook** `useForTicket` (FEATURE-0904): returns at once when tracking is off (D10); else reads the components of the lines' serves, works out each stock item's amount (D3) and calls `applyMovements` with one `consume` row per stock item, `ticketId` set and the ticket's `businessDayId` (D11). It checks no permission: the ticket's use case already did. A serve with no recipe uses nothing (spec "Untracked serve"), and a counter serve uses stock once (spec "Counter serve").
- **Once per ticket** is a database rule as well as the transition's: the partial unique index `stock_movement_consume_once` on `("ticketId", "stockItemId") WHERE kind = 'consume'` (D21). The ticket's conditional update already lets one of two concurrent ready actions through (spec "Two devices mark the same ticket ready"); the index is the backstop for a future path that forgets it, and makes that path fail loudly.
- **No stock given back** (Q-09's proposed default): a ticket cancelled after it was ready (a voided bill cancels ready tickets, EPIC-04/D6) keeps its `consume` rows, because the drink was poured or the dish cooked (spec "Bill voided after the drink was ready"). A ticket cancelled before it was ready never used any. The `reverse` kind stays unused until remakes and cancels are specified.
- *Changed from the first design:* `service` no longer calls `stock.useForTicket` through `stock/index.ts`; the hook is wired by `createCore()`, so neither module imports the other. Counter serve from `ready` is spelled out. Cancellation is decided.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0904 (PR #131), FEATURE-0903 (PR #130), FEATURE-0907 (PR #132), integration (PR #134):* the tracking is read once, before the use case's transaction opens, never inside it: reading the flag inside needs a second pool connection while the transaction holds the first, so under a full pool the request waited until the 5-second transaction timeout. `createCore()` reads `stockTracking()` before the ticket use case and hands its hooks that value; the recipe save, the `stock-sync` job and delivery, waste and count (`trackingReadFirst` in `services/movements.ts`) do the same. The hook types are declared in `stock`, and `createCore()` adapts them, so `service`'s `ServiceHooks` names no stock type.

### D3. Amount used, in integers (kept)

- Per ticket line and recipe component: `ceil(component.quantity × line.quantity × (10000 + lossBp) / 10000)` in base units, rounded up once per line (`amountFor` in `domain/amounts.ts`). A 12% loss on one 500 ml pint is 560 ml (spec "Pint of draft with line loss"), and nothing is lost to fractions over a shift.
- The lines of one ticket that use the same stock item are summed into one `consume` row per stock item, which is what the unique index expects (spec "Mixed kitchen ticket").
- `lossBp` is basis points (1200 = 12%); the form takes a percentage with at most two decimals (D12).

### D4. Servings left, read on its own

- **The rule** (`servingsLeft` in `domain/servings.ts`): for a serve with components, `min over its components of floor(max(onHand, 0) / perServing)`, where `perServing = ceil(quantity × (10000 + lossBp) / 10000)`; a serve with none is not tracked. So 200 ml of whisky is "5 left" for a 40 ml single and "2 left" for an 80 ml double (spec "Last singles in the bottle").
- **Its own read, not part of the cached menu:** `GET /stock/servings-left` (D16) answers `{ tracking, serves: [{ serveId, left }] }` for every tracked live serve of a shown item, in one query over `ServeComponent` and `StockItem`, uncached (D20). It needs `menu.item.view` (in middleware), the menu's permission, so waiters and the cashier read it while holding no stock permission. While tracking is off it answers `{ tracking: false, serves: [] }`. The ordering screens merge it into the orderable menu, which stays one cached copy for everyone (EPIC-02/D5; ARCH-006 §4), because a pour would otherwise clear that cache on every ready ticket.
- **None left is not addable** (spec "Serve with none left"): stock's `servingsLeft` hook (FEATURE-0904) answers for the given serves (empty while tracking is off). `addDraftItem` refuses a serve whose answer is 0 with `conflict`, `details.reason = "none_left"`, "{Item}, {serve}: none left in stock"; `sendRound` counts a line whose serve has 0 left as unavailable (EPIC-03/D4's `unavailable` refusal, the line's serve named). A draft with more than the servings left (3 doubles when 2 are left) is allowed: the screen shows "2 left", and stock never blocks service beyond zero (D7). The cashier's approval checks nothing.
- *Changed from the first design:* servings left is no longer joined into the orderable menu read model, which stays cached; the send check is added; the refusal is named.

### D5. Automatic sold out beside the manual one

- **The verdict** (`soldOutVerdict` in `domain/sold-out.ts`) for one menu item: `out_of_stock` when tracking is on, every live serve of the item is tracked and every one has 0 left; else none. An item with any untracked serve is never sold out for stock (spec "Item with an untracked serve").
- **Who writes it.** `menu` exports `setStockSoldOut(ctx, tx, changes)` (the base adds it to `menu/services/availability.ts`), the one place `out_of_stock` is set and cleared: for each `{ itemId, soldOut }` it locks the item, makes a conditional update (`soldOutReason IS NULL → 'out_of_stock'`, or `'out_of_stock' → NULL`), so a `manual` reason is never touched and staff always win (spec "Sold out by hand stays sold out"); for each row it changed it writes the audit entry (D18) and signals `menu.changed` on `MENU_TOPICS`, and it registers `{ kind: "menu" }` with the after-commit hook as `signalled()` does, so the Redis copy and the public menu's `menu` tag are cleared once the transaction commits (EPIC-08/D18). The manual sold out keeps refusing an `out_of_stock` item (EPIC-02/D4) and says why.
- **When it is worked out:** at the end of `applyMovements`, for the menu items whose live serves use a touched stock item (`ServeComponent(stockItemId)`), in the same transaction (spec "Last pour empties the bottle", "Delivery after an automatic sold out"); after a recipe is saved, for that serve's item (D9); and by the `stock-sync` job every minute for every item (D19), which catches what no movement touches: the flag switched on or off, a serve added or retired on the menu, a manual sold out cleared while the stock was empty.
- *Changed from the first design:* the write is `menu`'s, not `stock`'s; the job is added; the audit entry has no actor (D18).

### D6. One running total per stock item (kept)

- The v2 prototype kept `open` (ml left in the open bottle) and `full` (sealed packs). This design keeps only `onHand` in base units, and shows packs as `floor(onHand / packSize)` plus the rest (`packsOf` in `domain/packs.ts`): 4,160 ml of a 750 ml bottle is "5 bottles + 410 ml" (spec "Spirit on hand"). Below zero shows the base units only.
- A whole-bottle serve is a 750 ml component like any other.
- **Trade-off:** the system cannot tell 5 sealed bottles from 6 half-empty ones. For one venue with a weekly count that is acceptable, and it avoids a second balance that would have to stay in step with the ledger.

### D7. Below zero is allowed and flagged (kept)

- There is no `onHand >= 0` CHECK: service never waits on the stock record (spec "Bottle not entered as received"). Below zero almost always means a delivery was not entered.
- The item shows "Count needed" while `onHand < 0`; servings left treat it as 0 (D4). The stock list's `countNeeded` filter lists them (D14).

### D8. Low stock on the crossing only

- An item is **low** while `onHand <= lowAt` (spec "Low list first").
- `applyMovements` compares each item's `onHand` before and after (`lowStockCrossing` in `domain/low-stock.ts`). A movement from above `lowAt` to at or below it notifies, in the movement's transaction, every active account that holds `stock.item.view` in the item's station scope, admin included (as `holdersOf` counts them, EPIC-06/D20's amendment): a `low_stock` notification "Low stock: Habesha draft, 29,640 ml left", linking to `/stock?item={id}`, entity type `stock-item` (spec "Keg runs low during service"). A further drop while already low sends nothing.
- A movement from at or below `lowAt` to above it dismisses that item's undismissed `low_stock` notifications for everyone (`notifier.dismiss({ entityType: "stock-item", entityId })`), so the next crossing alerts again (spec "Alert after a delivery and a second crossing"). Changing `lowAt` itself (D12) sends and dismisses nothing; the list shows the new state.
- The notifier's `cleared()` is registered with the transaction's after-commit hook, since `applyMovements` runs inside another use case's transaction (the ticket's, D2).
- *Changed from the first design:* the recipients are holders of a permission, not role names; the rise dismisses the old alert.

### D9. Recipes per serve

- **`GET /stock/recipes?itemId=`** (`stock.recipe.manage`): each live serve of the item with its components (`stockItemId`, the stock item's name, unit and archived state, `quantity`), its servings left (D4) and the serve's `version`. **`PUT /stock/recipes/{serveId} { version, components: [{ stockItemId, quantity }] }`** (`stock.recipe.manage`) replaces the serve's `ServeComponent` rows; an empty list makes the serve untracked.
- **In one transaction:** `menu.lockServeForRecipe(tx, serveId)` (the base's export) locks the serve and answers its item's id, name and station, `retiredAt` and `version`; then the checks: an unknown serve is `not_found`; a retired one `conflict` `serve_retired`; a different `version` `record_changed`; each component's stock item must exist (`validation` on `components.{n}.stockItemId`, "Choose a stock item from the list"), be live (`validation`, "{name} is archived") and be of the item's station (`validation`, "{name} is bar stock; a kitchen dish can only use kitchen stock", spec "Station mismatch"); a stock item twice is `validation` on the second; `quantity` is a whole number from 1 to 100,000 base units; at most 20 components. Then the rows are replaced, `menu.bumpServeVersion(tx, serveId, version)` makes the conditional version bump (DEC-0020), `menu.recipe-changed` is written (D18), the item's sold out is worked out again (D5), and `stock.changed` is signalled for the touched stock items (D17).
- **Forward only** (spec "Pour size changed mid-shift"): movements store amounts, never a recipe, so a change applies to tickets that become ready after it.
- The admin menu item form shows a recipe section per serve while the actor holds `stock.recipe.manage` (FEATURE-0909).
- *Changed from the first design:* the route moves from `/menu/serves/{id}/recipe` to `/stock/recipes/{serveId}` under the new `stock.recipe.manage` (in the `stock` module, so the flag switches it off), and the serve's version is bumped through `menu`'s export.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0903 (PR #130):* the save compares the locked serve's version before it writes, then bumps it through `menu.bumpServeVersion`, and throws if the bump is refused, so the replaced rows roll back (a refusal returned from `withTx` would commit them). A save that changes nothing still bumps the version but writes no audit entry. `GET /stock/recipes?itemId=` gives each live serve of a menu item with its components, servings left (`null` for an untracked serve, whatever the tracking) and version; the components are listed by name.

### D10. Permissions and the `stock` flag

Permissions in DEC-0028's form; the migration `stock_permissions` grants them (a test compares the rows with `SYSTEM_ROLES`); admin holds all through `*`:

| Permission | Scopes | Roles | Allows |
| --- | --- | --- | --- |
| `stock.item.view` | `bar`, `kitchen` | bartender `bar`, kitchen `kitchen` | The stock list, one item and its history (D12, D14) of that station; the screen `/stock`; the low-stock notification (D8) |
| `stock.waste.record` | `bar`, `kitchen` | bartender `bar`, kitchen `kitchen` | Log waste on that station's items (D13) |
| `stock.delivery.receive` | — | admin only | Record a delivery (D13) |
| `stock.count.record` | — | admin only | Record a count (D13) |
| `stock.item.manage` | — | admin only | Add, edit, archive and restore stock items (D12) |
| `stock.recipe.manage` | — | admin only | Read and set recipes (D9) |

- Waiters, the cashier, front desk and housekeeping hold none (spec "Cashier tries the stock list"; Open Questions on the cashier). Admin may grant any of them to a custom role.
- **Checked before the body is read.** Every route lists its permission in `middleware`, before `idempotent` and before zod reads the body or query. For the two scoped permissions the station is known only once the item is read, so the base adds `requirePermissionInAnyScope(guard, permission, scopes)` to `packages/api/src/middleware/principal.ts`: it lets through an actor who holds the permission in at least one of the scopes and refuses everyone else with the guard's own decision; the use case then checks the item's scope (DEC-0017), as `stationTicket` does (EPIC-03/D6). A waiter, or anyone while `stock` is off for them, gets 403 even for a bad body (spec "Waiter tries the stock screen", "Bad body from someone not allowed").
- **The flag decides two things.** For a person, as every switchable module: while `stock` is off for them every `stock.*` permission is refused with `module-off` and `/stock` is hidden (ARCH-005 §2). For the venue, **tracking**: whether tickets use stock, servings left are answered and items go sold out for stock, is the flag evaluated with no subject (its own on/off, window and default, ignoring role and person targets), as a guest's flag is (EPIC-08/D7). The app passes it as `stockTracking: () => venueFlag("stock")` (`venueFlag` in `apps/web/src/server/feature-flags.ts`, the same evaluation as `guestFlag`) to `createCore()`, to the servings-left wiring and to the job. So a flag targeted at admin only lets admin try the screens while the ledger stays off for the venue, and the ledger never depends on who marked the ticket ready (Open Questions).
- **Tracking off** (spec "Venue opens without stock"): no movement is written by tickets, servings left answers `tracking: false`, nothing goes sold out for stock, and the job clears every `out_of_stock` within a minute (D19). The ledger and the recipes stay.
- *Changed from the first design:* keys follow DEC-0028 (`stock.item.view` with scopes instead of `stock.view:bar`), recipes get their own permission in `stock`, the migration and the middleware rule are added, and tracking follows the venue's flag value.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0901 (PR #125):* the `/stock` screen is not yet declared on the permissions: declaring it breaks the navigation test until FEATURE-0908 adds its `STAFF_SCREENS` entry, as EPIC-07 and EPIC-08 did. `permissionForScreen` gives only a permission's first scope, so FEATURE-0908's `requireScreen("/stock")` must accept either station. The bartender's role now has 11 grants.
- *2026-12-31, FEATURE-0901 (1.8):* `/stock` is now declared, in both scopes, with a placeholder page, by the base and not by FEATURE-0908. `requireScreen` checks the scope the person holds (`permissionsForScreen` in `@waldo/capabilities`), so either station opens it and no refusal is audited for the other's.

### D11. Dates and "today"

Dates are local dates in `VenueSettings.timezone`; instants are written from `ctx.clock`.

| Rule | Holds when |
| --- | --- |
| A movement's `at` | `ctx.clock.now()` |
| A `consume` row's business day | the ticket's own `businessDayId` |
| Any other movement's business day | the open business day (`settings.openDayOf`), else `null` (a delivery at 09:00 before the day opens) |
| The stock screen's day | the open business day; else the most recently closed one, labelled "{13 Dec}, day closed"; else none |
| Used today | `−Σ quantity` of `consume` rows of the screen's day, per item |
| Waste today | `−Σ quantity` of `waste` rows of the screen's day, per item |
| Never counted | `StockItem.countedAt IS NULL` (D13) |

- So a pour at 01:00 with 13 December's day still open counts in 13 December's "used today" (spec "Bartender checks a bottle"), and a delivery before the day opens is in the history but not in any day's figures.
- The history shows `at` in the venue's time zone (D14); it has no date filter.

### D12. Stock items

- **Fields** (`createStockItemSchema`, `updateStockItemSchema` in `@waldo/contracts`' `stock.ts`):

| Field | Rule | Message |
| --- | --- | --- |
| `name` | trimmed, 1 to 80 characters; unique across the venue, archived items included (`citext`) | "Enter a name" / "Keep the name under 80 characters" |
| `station` | `bar` or `kitchen` | "Choose the bar or the kitchen" |
| `category` | optional, trimmed, at most 40 characters ("Spirits", "Draft", "Meat"; v2's chips) | "Keep the category under 40 characters" |
| `unit` | `ml`, `g` or `piece` | "Choose ml, g or piece" |
| `packSize`, `packLabel` | both or neither; `packSize` a whole number from 1 to 1,000,000; `packLabel` 1 to 30 characters ("bottle", "keg", "case") | "Enter the pack's size and name together" / "A pack holds at least 1 {unit}" |
| `lowAt` | a whole number from 0 to 100,000,000 | "Enter the low-stock level as a whole number of {unit}" |
| `lossPercent` | 0 to 50 with at most two decimals, stored as `lossBp` (`12` → 1200) | "Loss is a percentage from 0 to 50" |

- **Add** (`POST /stock/items`, `stock.item.manage`) creates the item with `onHand` 0 and no count (spec "Add a spirit"). A name in use is `conflict`, `details.reason = "name_taken"`, "There is already a stock item named Injera", with `details.archived: true` and "… It is archived: restore it instead" when it is (spec "Duplicate name").
- **Edit** (`PATCH /stock/items/{id} { …, version }`, `stock.item.manage`), version-checked (DEC-0020). `station` and `unit` cannot change once the item has a movement or a recipe: `conflict`, `details.reason = "in_use"`, "The station and unit cannot change once the item has stock or is in a recipe". `onHand` is never edited: a count does that (D13).
- **Archive** (`POST /stock/items/{id}/archive { version }`, `stock.item.manage`) sets `archivedAt`; refused while a live serve's recipe uses it, with `conflict`, `details.reason = "in_recipes"` and `details.serves` (`{ itemName, serveName }`), "Remove it from these recipes first: Negroni" (spec "Archive an item still in a recipe"). An archived item leaves the lists, takes no movement (`conflict`, `details.reason = "archived"`, "This stock item is archived") and cannot join a recipe; its movements stay (spec "Archive a discontinued spirit"). **Restore** (`POST /stock/items/{id}/restore { version }`) clears it.
- **No delete:** a stock item is never deleted, so its history never loses a row (spec "Archive a discontinued spirit").
- Every write is audited (D18) and signalled (D17).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0902 (PR #129):* the list puts low items first, then category (none last), then name, and carries the screen's day, used and wasted today, the recipe count and `neverCounted`. An item's station and unit stay fixed once any recipe uses it, a retired serve's included, but a retired serve's recipe does not block archiving. An edit that changes nothing, archiving an archived item and restoring a live one answer the item unchanged, with no audit entry or signal; editing an archived item is refused with `archived`. `name_taken` carries `details.archived`.

### D13. Deliveries, waste and counts

- **Amounts** are `{ quantity, in }`: `in = "units"` (base units) or `"packs"` (× `packSize`; an item with no pack size is `validation` on `in`, "This item has no pack size: enter the amount in {unit}"). `quantity` is a whole number from 1 to 100,000 packs or 1 to 100,000,000 units (`toUnits` in `domain/quantity.ts`).
- **Receive** (`POST /stock/items/{id}/receipts { quantity, in, note? }`, `stock.delivery.receive`): one `receive` row of `+units` (spec "Case of beer delivered"). `note` is optional, at most 200 characters, kept as the row's `reason`.
- **Waste** (`POST /stock/items/{id}/waste { quantity, in, reason }`, `stock.waste.record` in the item's scope): one `waste` row of `−units`. `reason` is trimmed, 1 to 200 characters; blank is `validation` on `reason`, "Enter why it was wasted" (spec "Waste without a reason"). The screen offers v2-style presets ("Dropped glass", "Spilt", "Bad pour", "Expired", "Other").
- **Count** (`POST /stock/items/{id}/counts { counted, onHandSeen, reason? }`, `stock.count.record`): `counted` is the base units found, a whole number from 0 to 100,000,000 (the form may take packs plus the rest and convert them). In one transaction under the item's lock: when `onHand` differs from `onHandSeen`, the count is refused with `conflict`, `details.reason = "moved_since_read"` and `details.onHand`, "Stock moved while you counted: it is now 8,640 ml. Save your count anyway?", and the screen resends with the new `onHandSeen` (spec "Count during service"); when `counted = onHand`, nothing is recorded but `countedAt` (spec "Count matches"); else one `count_adjust` row of `counted − onHand`, and `reason` (1 to 200 characters) is required: "Enter why the count differs" (spec "Count finds less than expected"). Every count sets `StockItem.countedAt` and bumps `version`.
- Counts are allowed at any time, during service too (Open Questions). There is no "undo": a mistake is corrected by a count (spec "Wrong delivery entered").
- Each accepts an `Idempotency-Key` (DEC-0038); a replay answers the first result. Each answers the item view (D14).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0905 (PR #126):* each movement locks the item and makes every check before it writes. A delivery and waste do not bump the item's `version`. A count of an archived item is refused with `archived`, even when it matches; a matching count writes no row but sets `countedAt`, bumps `version` and signals `stock.changed` itself. Waste is refused before the item is read for someone with `stock.waste.record` in no station, and with `out-of-scope` once it is read for someone of the other station.

### D14. Reading stock: the list, one item, the history and paging

- **The item view** (`stockItemSchema`): `id`, `name`, `station`, `category`, `unit`, `packSize`, `packLabel`, `onHand`, `packs` (`{ whole, rest }` or `null`, D6), `lowAt`, `lossPercent`, `low` (D8), `countNeeded` (D7), `countedAt`, `usedToday`, `wasteToday` (D11), `recipeCount` (live serves using it), `archivedAt`, `version`.
- **`GET /stock/items?station=&archived=`** (`stock.item.view` in any scope, in middleware): `station` defaults to every station the actor may view; asking for one they may not is 403 `out-of-scope`. Order: low items first, then by category, then name (spec "Low list first"). The answer has `day` (`{ businessDate, open }` or `null`, D11), `neverCounted` (how many listed items have no count, for D22's warning) and the items. **Not paged:** one venue has well under 500 stock items, and the screen filters them in the browser (search, All, Low, Count needed, the categories).
- **`GET /stock/items/{id}`** (`stock.item.view` in the item's scope): the view; an unknown id is `not_found`, "No such stock item", and an item of another station is 403 `out-of-scope`.
- **`GET /stock/items/{id}/movements?kinds=&cursor=`** (`stock.item.view` in the item's scope): the history, newest first by `at` then `id`, **50 a page** with no other size, on the `(stockItemId, at)` index. Each row: `id` (the `BigInt` as a string), `at`, `kind`, `quantity`, `balanceAfter`, `reason`, the ticket's label (`B-12`, through the row's `ticketId`), the actor's name, and the business date. `balanceAfter` is `onHand` less the sum of every newer movement, worked out in the query, so the rows always add up to the amount on hand (spec "Ledger always matches on hand"). `kinds` is any of the five kinds (an unknown one is `validation` on `kinds`). `nextCursor` is opaque (base64url of the last row's `at` and `id`) or `null`; one this list did not give is `validation` on `cursor`, "This link to a page is no longer valid" (as EPIC-06/D21's amendment); the cursor carries no filter.
- **Servings left** (D4) is not paged: one row per tracked serve.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0906 (PR #127):* `GET /stock/items/{id}/movements` works out `balanceAfter` in the query that reads `onHand`, so its first row always matches it; `kinds` filters the rows and never a balance. Each row's ticket is labelled with `service`'s `ticketLabel`, which `stock` imports from `service`'s `index.ts`. Times are UTC ISO; the screen shows them in the venue's time zone.

### D15. Contracts, validation and refusals

- `@waldo/contracts` gains `stock.ts`: the item schemas and view (D12, D14), the list query and answer, the amount input, receive, waste and count bodies (D13), the movement and history page (D14), the recipe read and write (D9), servings left (D4), `STOCK_MESSAGES` (every text of this design), `STOCK_CONFLICT_REASONS` and the limits (`STOCK_PAGE_SIZE` 50, `MAX_LOSS_PERCENT` 50, `MAX_RECIPE_COMPONENTS` 20 and the others above); `realtime.ts` gains `stock.changed`; `audit.ts` gains D18's actions.
- Every refusal is named:

| Refusal | Answer |
| --- | --- |
| No permission, or `stock` switched off for the actor | 403, the guard's reason (`not-granted`, `module-off`, `out-of-scope`) |
| A bad field, query value or `kinds` | `validation` on the field, D12's and D13's messages |
| A cursor this list did not give | `validation` on `cursor` (D14) |
| An unknown stock item or serve | `not_found`, "No such stock item" / "No such serve" |
| The record changed since it was read | 409 `record_changed` |
| A name in use | 409 `conflict`, `details.reason = "name_taken"`, `details.archived` |
| Station or unit changed while in use | 409 `conflict`, `details.reason = "in_use"` |
| Archive while in a recipe | 409 `conflict`, `details.reason = "in_recipes"`, `details.serves` |
| A movement on an archived item | 409 `conflict`, `details.reason = "archived"` |
| Packs on an item with no pack size | `validation` on `in` |
| Waste with no reason, or a count that differs with no reason | `validation` on `reason` |
| The count's item moved since it was read | 409 `conflict`, `details.reason = "moved_since_read"`, `details.onHand` |
| A recipe on a retired serve | 409 `conflict`, `details.reason = "serve_retired"` |
| A recipe component unknown, archived, of the other station or twice | `validation` on `components.{n}.stockItemId` |
| A serve with none left added to a draft (in `service`) | 409 `conflict`, `details.reason = "none_left"` (D4) |
| A draft line with none left at send (in `service`) | EPIC-03/D4's `unavailable` refusal (D4) |

### D16. Routes

All under `/api/v1/stock`, tag `stock`, declared by the base (FEATURE-0901) with their permission in `middleware`, each answering 503 `unavailable` until its lane wires it (EPIC-07/D2's amendment):

| Route | Middleware, in order | Lane |
| --- | --- | --- |
| `GET /stock/items` | `requirePermissionInAnyScope("stock.item.view")` | 0902 |
| `GET /stock/items/{id}` | as above | 0902 |
| `POST /stock/items` | `requirePermission("stock.item.manage")`, `idempotent` | 0902 |
| `PATCH /stock/items/{id}` | as above | 0902 |
| `POST /stock/items/{id}/archive`, `/restore` | as above | 0902 |
| `GET /stock/recipes?itemId=` | `requirePermission("stock.recipe.manage")` | 0903 |
| `PUT /stock/recipes/{serveId}` | `requirePermission("stock.recipe.manage")`, `idempotent` | 0903 |
| `GET /stock/servings-left` | `requirePermission("menu.item.view")` | 0904 |
| `POST /stock/items/{id}/receipts` | `requirePermission("stock.delivery.receive")`, `idempotent` | 0905 |
| `POST /stock/items/{id}/waste` | `requirePermissionInAnyScope("stock.waste.record")`, `idempotent` | 0905 |
| `POST /stock/items/{id}/counts` | `requirePermission("stock.count.record")`, `idempotent` | 0905 |
| `GET /stock/items/{id}/movements` | `requirePermissionInAnyScope("stock.item.view")` | 0906 |

- The body and query are read only after every middleware has passed. The use case checks the same permission again, with the item's scope where it has one (DEC-0017).
- The job is `/api/cron/stock-sync` (D19), registered beside the others in `apps/web/src/server/api/platform.ts`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0901 (PR #125):* the movement posts and the item create answer 201. The base worded the messages this decision leaves out (amounts, a component listed twice, a retired serve, too many components, `onHandSeen`, `archived`, `kinds`, and the pack label, note and reason lengths); the recipe query's unknown item is "No such menu item".

### D17. Signals and notifications

| Action | Signal and topics |
| --- | --- |
| Any movement (ticket, delivery, waste, count) | `stock.changed` (the stock item's id) on the item's station topic (`bar` or `kitchen`), once per item; also on `floor` and `cashier` when the servings left of a serve using it changed (D4) |
| A stock item added, edited, archived or restored | `stock.changed` on its station topic |
| A recipe saved | `stock.changed` for its stock items on the station topic, `floor` and `cashier` |
| An item sold out or available for stock | `menu.changed` on `MENU_TOPICS` (D5), plus the menu cache cleared after commit |
| Low stock crossed | the `low_stock` notification on each recipient's `user:{id}` (D8) |
| Back above the low level | the dismissals on `user:{id}` (D8) |

- `stock.changed` is `{ type, id }` (DEC-0039) and adds **no realtime area**: the stock screen listens on `bar` or `kitchen`, which bartenders and kitchen staff already hold (admin holds every area), and the ordering screens on `floor` or `cashier`. Each screen refetches at most once every 3 seconds, the last signal always followed by a fetch, and on reconnect (`useLiveRefresh`, ARCH-007 §7) (spec "Stock screen updates live", "Servings left update live").
- A ticket's own `ticket.changed` is unchanged (EPIC-03/D9).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-31, FEATURE-0908 (8.4):* on `/stock` only an item's history is read at most once every 3 seconds. The list and the open item are read on every signal, as every board is (ARCH-007 §7): at the slower pace a change just after a read would show after 3 seconds and the time of the read, which is later than the spec allows.
- *2026-12-31, FEATURE-0910 (10.1):* the servings left on the ordering menus are read on every signal too, for the same reason. The bar does not hear `floor` or `cashier`, so a bartender's menu follows bar stock live, but the servings left of a kitchen item only at the next signal or read. When the API refuses such a serve, the menu is read again.

### D18. Audit

Transactional entries (ARCH-006 §7), entity type `stock-item` unless said:

| Action | When | `before` / `after` |
| --- | --- | --- |
| `stock.item-created` (new) | D12 add | — / the fields |
| `stock.item-changed` (new) | D12 edit | the changed fields (a loss change shows `lossBp` both ways, spec "Loss change audited") |
| `stock.item-archived`, `stock.item-restored` (new) | D12 | `{ archivedAt }` |
| `stock.received` (new) | D13 | `{ onHand }` / `{ onHand, quantity }`; `reason` the note |
| `stock.wasted` (exists) | D13 | `{ onHand }` / `{ onHand, quantity }`; `reason` |
| `stock.count-corrected` (new) | D13, only when the count differs | `{ onHand }` / `{ onHand: counted, difference }`; `reason` (spec "Count correction audited") |
| `menu.recipe-changed` (exists) | D9; entity type `menu-item`, `metadata.serveId` | the components before and after |
| `menu.sold-out`, `menu.available` (exist) | D5, automatic; entity type `menu-item` | `{ soldOut }`; `reason` "Stock ran out: Campari" or "Stock is back: Campari", or "Stock tracking switched off" from the job; no actor, `actorLabel` "Stock", `metadata.cause` `movement` or `sync` |

- **Not audited:** a ticket's `consume` rows (the ledger records them, with the actor and the ticket, as nights are not audited, EPIC-06/D24) and a count that matches (it sets only `countedAt`).
- `AUDIT_ACTION_GROUPS`' `stock` group (EPIC-07/D13) gains the new `stock.*` actions; `menu.recipe-changed`, `menu.sold-out` and `menu.available` stay in `menu`, so every action is still in exactly one group.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0905 (PR #126):* in `stock.received` and `stock.wasted`, `after.quantity` is the signed amount, so waste is negative.

### D19. The `stock-sync` job

- `/api/cron/stock-sync`, **every minute**, under the transaction advisory lock `hashtext('flamingo:cron:stock-sync')`, with a job context without an actor (as `night-audit`'s, ARCH-006 §6). It reads `stockTracking()` once, works out the verdict of D5 for every menu item with a live serve (one query, the same rule as `applyMovements` uses), and passes the items whose stored `out_of_stock` differs to `menu.setStockSoldOut` in one transaction: with tracking off, every `out_of_stock` item becomes available.
- It is idempotent: with nothing to change it writes nothing and signals nothing. It answers `{ soldOut, available }` counts for the scheduler's log.
- It runs whatever the `stock` flag says, so switching the flag off clears automatic sold outs within a minute (spec "Stock tracking switched off"), switching it on applies them within a minute, and a serve added to or retired from a sold-out item is caught within a minute (spec "New serve on a sold-out item").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0907 (PR #132):* the job runs in one transaction under `hashtext('flamingo:cron:stock-sync')` and answers `{ ran, tracking, soldOut, available }`; an overlapping call answers `ran: false`. With tracking off it reads the items sold out for stock and makes them available with the reason "Stock tracking switched off". A delivery that commits between the job's read and its lock can be sold out again until the next run or movement, within a minute; the two cannot deadlock.

### D20. Speed

- **Scale.** One venue: about 80 stock items, 150 tracked serves, 1,000 ticket lines and so about 600 `consume` rows a day; a year is about 250,000 movements.
- **The ready hook** adds, inside the ticket's transaction: one read of the lines' components, one `SELECT … FOR UPDATE` of the touched items in `id` order, one multi-row `INSERT` of movements, one `UPDATE … FROM (VALUES …) RETURNING` for before and after, one read of the affected menu items' serves, and a notification or sold-out write only on a crossing. A 10-line ticket touches at most about 20 items by primary key. FEATURE-0904 measures `markReady` for a 10-line kitchen ticket against the test database and records it in its pull request; the hook must add under 50 ms at p95, far inside the 3-second live budget (spec "Ready stays fast").
- **Servings left** is one query over `ServeComponent` joined to `StockItem` and the live serves, a few milliseconds at this size, so it is **not cached** in Redis or Next: it changes on every pour, and a cache would be cleared as often as it is read. No `CachedData` kind is added; nothing changes with `REDIS_ENABLED` (DEC-0037). The orderable menu's cache stays as it is, cleared only when an item's sold out changes (D5).
- **New index** `StockMovement(businessDayId, stockItemId)` for "used today" and "waste today" over the list (D11). The history uses `(stockItemId, at)`; the hook's lookups use the primary keys and `ServeComponent(stockItemId)`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0904 (PR #131):* on a 10-line kitchen ticket stock use adds 15.3 ms at p95 with Redis off and 16.3 ms with it on, against the 50 ms mark (about 137 ms before the tracking was read outside the transaction). On a shared CI runner the same test measured 36.6 ms at the median and 72.2 ms at p95, so it holds the mark only off CI or with `STOCK_TIMING=1`, and CI only logs the timing (integration, PR #134).

### D21. Database rules

One migration, `stock`, made with `--create-only`; `stock_permissions` grants D10's permissions.

| Rule | Enforced by |
| --- | --- |
| Once per ticket | partial unique index `stock_movement_consume_once` on `("ticketId", "stockItemId") WHERE kind = 'consume'` (D2) |
| A movement's sign | CHECK `stock_movement_sign`: `receive` and `reverse` > 0; `consume` and `waste` < 0; `count_adjust` ≠ 0 |
| A ticket only where it belongs | CHECK `stock_movement_ticket`: `ticketId` set exactly for `consume` and `reverse` |
| A reason's length | CHECK `stock_movement_reason_length`: `reason` null or trimmed 1 to 200 (beside `init`'s `stock_movement_reason`) |
| An item's texts | CHECK `stock_item_texts`: `name` trimmed 1 to 80; `category` null or trimmed 1 to 40 |
| Pack size and name together | CHECK `stock_item_pack`: both null, or `packSize > 0` and `packLabel` trimmed 1 to 30 |
| Sane levels | CHECK `stock_item_levels`: `lowAt >= 0`; `lossBp` 0 to 5000 |
| A recipe amount | CHECK `serve_component_max`: `quantity <= 100000` (beside `serve_component_positive`) |
| New columns | `StockItem.category` (text, nullable), `StockItem.countedAt` (`timestamptz(3)`, nullable) |
| "Today" sums | index `StockMovement(businessDayId, stockItemId)` (D20) |

- `onHand` has no CHECK (D7). The station rule of a recipe (D9) and the archived rule are the use case's: they span tables.
- Every existing row passes: there is no stock row outside tests.

### D22. Screens

- **`/stock`** (admin, bartender, kitchen; 768 px first, then 375 px and desktop; v2's `stockV`): search, chips All, Low, Count needed and the categories with counts; cards with the name, "5 bottles + 410 ml" and the base units, "Low" or "Count needed", "12% line loss", and "used 480 ml today · waste 40 ml" with the day of D11; low items first. A bartender sees bar items and kitchen staff kitchen items; admin has a Bar / Kitchen switch. Actions on a card, as the actor's permissions allow: "Log waste" (amount, unit or pack, a preset or typed reason), "Receive" (packs or units, note), "Count" (the amount found, the reason when it differs, and D13's "Stock moved while you counted" confirmation). A warning "{n} items have never been counted. Enter opening counts before switching stock tracking on." while `neverCounted > 0` (spec "Warning before the first count"). Live (D17).
- **The item sheet** opened from a card (`/stock?item={id}`, the low-stock notification's link): the item's facts, "Edit", "Archive" or "Restore" for admin, and the history with its kind chips, "Load more" paging and the balance after each row (D14).
- **Admin's item form** (Business setup, inside `/stock`): D12's fields, the loss as a percentage.
- **Recipes on `/admin/menu`'s item form** (EPIC-02's screen, FEATURE-0208 8.1): a "Recipe" section under each serve with its components (stock item picker of the item's station, amount in its unit), the servings left, and "Save recipe"; shown only to a holder of `stock.recipe.manage`.
- **Servings left on the ordering menus** (EPIC-02's orderable-menu component, FEATURE-0205 5.3, used by `/floor/bills/[id]` and the bar's order screen, FEATURE-0306 6.4): "5 left" beside a tracked serve and its add button disabled at 0 ("None left"), from `GET /stock/servings-left`, refetched on `stock.changed` and `menu.changed`; nothing while `tracking` is false.
- The low-stock notification uses the inbox of EPIC-03 (FEATURE-0307 7.5).

### D23. Demo seed

`pnpm db:seed` adds the demo stock (FEATURE-0911, `apps/web/scripts/demo-stock.ts`, after every other step), from the v2 prototype:

- **Stock items:** v2's bar stock (`S.stock`, 22 items) and kitchen stock (24 items) with their station, category (v2's `kind`) and 12% loss on the two drafts. An item v2 counts one by one (it has a case: bottled beer and soft drinks, tilapia, eggs, injera, buns) is counted in `piece`, packed in its case (a "case" of 24, a "tray" of 30, a "batch" of 50), with `onHand` = v2's `full` and `lowAt` = v2's `par`. Every other item is counted in v2's base unit (`ml`, `g` or `piece`), packed in v2's `unit` of `size` ("bottle" of 750, "keg" of 50,000, "kg pack" of 1,000), with `onHand` = `full × size + open` and `lowAt` = `par × size`.
- **Opening counts:** one `count_adjust` row per item of that `onHand`, reason "Opening count", `businessDayId` null, `at` the seed's time, by the oldest active admin account, else the station's demo staff (Liya Mekonnen for the bar, Meron Alemu for the kitchen); `countedAt` set. Campari therefore starts at 120 ml (4 Negronis), Aperol at 790 ml and the cheesecake at 2 pieces, so the screen has low items to show.
- **Recipes:** v2's `KRX` for the kitchen dishes, the cocktails' `rx`, and each spirit's, wine's, tej's and draft's serves (`sv`: Single 40 ml, Double 80 ml, Bottle 750 ml; Glass 330 ml, Pint 500 ml, Jug 1,500 ml), and one piece per bottled beer and soft drink, matched to the demo menu's items and serves by name.
- **No collision:** it matches stock items by name, writes recipes only for serves with none and opening counts only for items with no movement, so a second run changes nothing; it writes no `consume` row, notification, audit entry or `soldOutReason` (the job applies D5 once tracking is switched on), and touches no ticket, bill or other seed's row; the demo day's past tickets used no stock. It refuses to run in production, as the other demo seeds do.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0911 (PR #133):* serve amounts, pack sizes and categories follow v2 exactly (Hennessy VS and Jägermeister bottles 700 ml, a 40 ml Jägermeister shot, 150 ml wine and 125 ml prosecco glasses, tej as a 330 ml berele or a 750 ml bottle, a 30,000 ml St. George keg, tilapia by the delivery of 10, buns by the bag of 24, Coca-Cola and Ambo water under "Soft"); 46 items and 61 recipes, with one piece per bottled beer and soft drink. The opening counts are taken by the oldest active admin, else Liya Mekonnen (bar) and Meron Alemu (kitchen). It skips an existing item whose station or unit differs, writes a recipe only when all its stock items are in the serve's station, matches a menu item only when exactly one shown item has the name, and keeps a recipe admin already set. `seed-demo.mjs` gains two lines, the import and the call.

## Risks / Trade-offs

- **[Recipes drift from what the bar really pours]** → Counts record the difference with a reason, and "used today" with the waste makes drift visible. Stock reports over time are a later epic's.
- **[Stock use slows down marking a ticket ready]** → A handful of primary-key writes inside a transaction that exists already; measured in FEATURE-0904 (D20).
- **[Automatic sold out surprises the bartender]** → It is audited with the stock item that ran out, shows in the sold-out list like a manual one, and a delivery reverses it at once.
- **[The flag switched on with no counts entered]** → Every tracked serve shows 0 left and its item comes off the menu within a minute. The stock screen warns while items have never been counted (D22), and `docs/deploy.md` says to enter opening counts first (FEATURE-0912).
- **[Up to a minute of lag for what no movement touches]** → The job (D19) covers a flag change and a menu change to serves; movements and recipe saves apply at once.
- **[A count during service]** → `moved_since_read` makes the counter confirm against the amount that moved (D13).
- **[No stock back for a voided bill's ready ticket]** → By design (D2): the drink was made; a count corrects anything else.
- **[One total cannot tell sealed from open]** → Accepted (D6).
- **[Servings left is uncached]** → One small query; if the floor's refetches ever show up in the database's load, cache it per generation like the menu (D20).

## Migration Plan

1. `stock` and `stock_permissions`, made with `--create-only` (D21). Existing rows pass: no stock row exists outside tests, and the new columns are nullable.
2. Deploy with `stock` off (its default). Admin switches it on for admin only, enters the stock items, recipes and an opening count for each item, then switches it on for everyone.
3. Rollback: switch the flag off; service keeps working, the job clears automatic sold outs and the ledger stays. Deploying the previous build also works: it ignores the new columns and index.

## Open Questions

Each has a proposed default, which the design above uses until the user answers.

- **Stock in v1 or after opening (Q-07).** Proposed: built now behind the `stock` flag, off by default; the venue switches it on once its opening counts are in (D10, Migration Plan).
- **Cancel and remake (Q-09).** Proposed: no stock given back; a ticket cancelled after it was ready keeps its use; `reverse` stays unused until remakes and cancels are specified (D2).
- **Cashiers and stock.** Proposed: no stock permission; the cashier sees servings left on the menu only (D10). Alternative: `stock.item.view` in both scopes for the cashier.
- **Open and sealed bottles.** Proposed: one running total per item (D6).
- **Counts during service.** Proposed: allowed at any time, with the moved-since-read confirmation (D13). Alternative: counts only while no day is open.
- **Whose flag decides stock use.** Proposed: the venue's value, with no targets (D10). Alternative: the acting person's, which lets one role's tickets skip the ledger.
- **Who receives and counts.** Proposed: admin only, as v2 ("Only the admin receives stock"); bartenders and kitchen staff log waste (D10).
- **Adding more than the servings left.** Proposed: allowed; only 0 left is refused (D4).
- **Who hears low stock.** Proposed: every holder of `stock.item.view` for the item's station, admin included (D8).
- **The loss cap.** Proposed: at most 50% (D12).
- **Lag of the automatic sold out after a flag or serve change.** Proposed: up to a minute, through the job (D19).
