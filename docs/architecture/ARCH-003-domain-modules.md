---
id: ARCH-003
title: Domain modules
status: draft
updated: 2027-01-02
---

# ARCH-003 · Domain modules

The business modules in `packages/core`, what each owns and how they call each other. The layering is DEC-0044, which supersedes DEC-0024; how it is built is EPIC-11's design.

| Module      | OpenSpec epic             | Owns (Prisma models)                                                       |
| ----------- | ------------------------- | -------------------------------------------------------------------------- |
| `staff`     | 1 add-staff-access        | User, Role, RolePermission, Notification                                   |
| `settings`  | 1, 4                      | FeatureFlag, FeatureFlagTarget, VenueSettings, BusinessDay, DayMethodTotal |
| `menu`      | 2 add-menu-and-venue      | MenuCategory, MenuItem, MenuServe                                          |
| `venue`     | 2                         | Section, DiningTable                                                       |
| `service`   | 3 add-table-service       | Bill, Round, RoundItem, Ticket, TicketCounter, TableCall                   |
| `billing`   | 4 add-bill-payment        | Adjustment, BillPart, BillPartLine, Payment, GatewayCharge, GatewayEvent   |
| `lounge`    | 5 add-lounge-reservations | Reservation                                                                |
| `inn`       | 6 add-inn-stays           | RoomType, Room, RoomStatusLog, Guest, Booking, RoomMove, Folio, FolioLine  |
| `stock`     | 9 add-stock               | StockItem, StockMovement, ServeComponent                                   |
| `requests`  | 8 add-public-site         | BookingRequest                                                             |
| `reporting` | 7 add-reporting           | read-only queries over all of the above                                    |

`staff`, `settings`, `menu`, `venue`, `service` and `billing` are required. `lounge`, `inn`, `stock`, `requests` and `reporting` are switchable: each follows a feature flag, and while it is off every permission in it is refused and its screens are hidden (DEC-0028, ARCH-005).

Built so far: the feature-flag use cases in `settings`, and the staff-account use cases in `staff` (list, add, edit, deactivate, reactivate, password reset) with its rules in `staff/domain/access-rules.ts`.
In `staff`, the notification service (EPIC-03/D7): `notifier(ctx)` writes and dismisses `Notification` rows inside another module's transaction and adds their `user:{recipient}` signals there, carrying the notification (DEC-0039); the caller awaits `cleared()` after the commit, which clears each recipient's cached inbox. `listNotifications` and `dismissNotification` are the caller's own inbox; the first reads through the inbox cache, the second clears it. `GuestCtx` has `cache` too, because the guest call notifies a waiter.
In `venue`: sections and tables (add, rename, reorder, move, soft removal; FEATURE-0206), and waiter assignment and "Share evenly" (FEATURE-0207).
In `service` (EPIC-03): bills and tabs, rounds, approval, station tickets, serving, the table board and open tabs, and guest calls, all served as `@waldo/core/service`. `settings` exports `openDayOf` for it, and the business day use cases (`openDay`, `currentDay`).
In `billing` (EPIC-04): payments, split bills, adjustments, void, the day close, gateway charges, webhooks, the charges sweep, the review list and payment settings, served as `@waldo/core/billing`.
In `lounge` (EPIC-05, behind the `lounge` flag): booking and changing a reservation with the overlap rule and the capacity and section-full warnings, the default length, seating, cancel, no-show, "Left without ordering", the Reservations list and the board's upcoming bookings, served as `@waldo/core/lounge`. It calls `service.openBillForSeating` and `service.closeEmptyBill` (inside its own transaction) and `staff.lockActiveWaiter`, and its two lists for the forms come from `venue.sectionsWithTables` and `staff.activeWaiters`, which check no permission themselves (EPIC-05/D3, D8). `billing`, a required module, calls `lounge.endWithBill(ctx, tx, billId)` inside its own transaction from `payPart` (which both paying the last part and settling a charge go through) and from `voidBill`; it does nothing for a bill with no seated reservation, and runs whatever the `lounge` flag says, so a seated reservation never keeps its table after the bill closes (EPIC-05/D9). `venue.removeSection` reads the section's booked reservations (EPIC-05/D15).
In `inn` (EPIC-06, behind the `inn` flag): room types, rooms and the check-in and check-out times; bookings with availability by type and room, cancel and no-show; check-in, check-out, departure changes and room moves; the folio view and its corrections; the chargeable rooms; room status changes and the housekeeping board; the room board and the booking lists; and the hourly `nightAudit` job (with `NightAuditCtx`, a job context without an actor), served as `@waldo/core/inn`. Its services are one file per feature (`rooms`, `settings`, `bookings`, `stays`, `night-audit`, `folio`, `room-charge`, `housekeeping`, `board`) with a repository each, beside the shared `repositories/records.ts` (selects, reads and locks), `availability.ts`, `room-status.ts`, `nights.ts` and `settings.ts`. It calls `settings.openDayOf` for a line's business day and `staff`'s `notifier`, and never imports `billing`, so it keeps its own `activeHoldersOf`. `billing` calls into it inside its own transaction: folio payments and charges (`billing/services/folio-payments.ts`, and the folio target in `settleCharge`, the sweep and the review list) use `lockOpenFolio`, `lockFolioToSettle`, `postFolioPayment`, `folioLabel`, `folioViewOf` and `folioBalance`; charge to room (`billing/services/room-charge.ts`) uses `lockStayInRoom`, `surnameMatches` and `postRoomCharge` around `payPart`. Charge to room takes `RoomChargeCtx = Ctx & { limiter }`, a per-use-case context like `ChargeCtx`, whose limiter port the app's wiring builds (EPIC-06/D1, D17, D19).
In `reporting` (EPIC-07, behind the `reporting` flag, but for the audit log viewer): the dashboard, the revenue, tips and exceptions reports, the audit log viewer and their CSV exports, served as `@waldo/core/reporting`. It owns no model and writes nothing but `report.exported` entries. Its services are one file per feature (`dashboard`, `revenue`, `tips`, `exceptions`, `audit-log`), each with a repository, beside `services/shared.ts` (`readReport`, which runs one answer's queries in one `REPEATABLE READ READ ONLY` snapshot with a 10-second statement timeout and JIT off, and `csvAnswer`, which audits an export after it) and the shared repositories `money.ts` (what money counts: counted bill payments, room nights and money received as SQL to compose, EPIC-07/D4, D9), `days.ts` and `snapshot.ts`. Its repositories read the other modules' tables and never write them. From other modules it imports only pure rules and labels: `inn`'s day rules and `folioLabel`, `lounge`'s day rules, and `service`'s `billLabel` and `REJECT_REASON_TEXT`; no module imports `reporting`. Its `index.ts` also exports the read-only figures (`countedBillTotals`, `moneyReceived`, `daysInRange` and the rest) for tests and cross-checks (EPIC-07/D1, D15).

In `requests` (EPIC-08, behind the `requests` flag): the guests' room and lounge requests and front desk's queue, served as `@waldo/core/requests`. It owns `BookingRequest` and writes nothing else of its own. Its domain holds `normalisePhone` (from `@waldo/contracts`), the transitions, `datePassed`, the prefills, the availability verdicts, the notice's title, the queue's cursor and the form token's age rules; `services/shared.ts` and `repositories/shared.ts` hold the permission constants, the refusals, `lockRequest`, the conditional `decide` and the signal, audit, notify and dismiss helpers, beside one file per feature (`submit`, `queue`, `decline`, `confirm`). Confirming saves the booking or reservation in the request's own transaction through `inn.createBookingIn` and `lounge.createReservationIn`, and the queue's hints come from `inn.requestRoomAvailability` and `lounge.requestTableAvailability`; `requests` imports those use cases, and neither `inn` nor `lounge` imports `requests` (EPIC-08/D1, D10, D11). The public site's reads belong to the modules that own the rows: `menu.publicMenu`, `venue.publicTable` and `venue.publicSections`, `inn.publicRoomTypes` and `settings.publicSiteSettings`, each giving only the strict `public*` shapes of `@waldo/contracts` (EPIC-08/D18, D20). `venue` also lists and replaces the tables' QR codes (`listTableQrCodes`, `replaceTableQrCode`, EPIC-08/D19), and `settings` reads and saves the site facts (`getSiteSettings`, `updateSiteSettings`).

In `stock` (EPIC-09, behind the `stock` flag): stock items, the ledger, recipes per serve, deliveries, waste, counts, an item's history, servings left and the `stock-sync` job, served as `@waldo/core/stock`. It owns `StockItem`, `StockMovement` and `ServeComponent`. One function writes `onHand`: `applyMovements` (`services/ledger.ts`) locks the items in `id` order, inserts the rows, moves `onHand`, raises or dismisses low stock on the crossing, signals `stock.changed`, and, while tracking is on, works out the sold out again through `menu.setStockSoldOut`. Locks are taken stock items first, then the menu item, then the serve. Its services are one file per feature (`items`, `recipes`, `usage`, `servings`, `movements`, `history`, `sync`) beside `services/shared.ts` and `ledger.ts`. `menu` adds `setStockSoldOut`, `lockServeForRecipe` and `bumpServeVersion` for it; `stock` imports those, `staff`'s `notifier`, and `service`'s `ticketLabel` and `PreparedTicket` type; it reads the business day itself (`repositories/day.ts`), and no module imports `stock`. Whether stock is tracked follows the `stock` flag's value for the venue (`venueFlag`), read once before a use case's transaction opens, never inside it (EPIC-09/D1, D2, D5, D10).

`createCore()` (`packages/core/src/core.ts`, exported as `@waldo/core`) wires listeners between modules once at start-up, so no two modules import each other: `staff` runs the `waiterRoleLost` listeners inside its deactivate and role-change transactions, and `venue.unassignWaiter` is registered there (EPIC-02/D10). The use cases that run listeners (`core.staff.update`, `core.staff.deactivate`) are called through it. `createCore({ stockTracking })` also binds `service`'s hooks (`ServiceHooks`: `ticketPrepared` on a ticket's first ready or counter serve, `servingsLeft` on adding a draft line and sending a round) to `stock`, so stock is used inside the ticket's transaction while `service` never imports `stock`; it reads the tracking before the transaction and hands the hooks that value. The app calls `markReady`, `counterServe`, `addDraftItem` and `sendRound` through `core.service`, built once in `apps/web/src/server/core.ts` (EPIC-09/D2).
Each module has the same shape:

```text
packages/core/src/settings/
├── domain/          pure rules: a business day's date, expected cash, target checks. Unit-tested without a DB.
│   ├── business-day.ts
│   └── feature-flags.ts
├── services/        use cases: (ctx, input) → Result<output, DomainError>
│   ├── business-day.ts
│   ├── day-close.ts
│   └── feature-flags.ts
├── repositories/    this module's Prisma queries: (db: Db | Tx, …) → rows
│   ├── business-days.ts
│   └── feature-flags.ts
└── index.ts         public surface: use cases, queries, types
```

- `domain/` imports `@waldo/contracts` and `@waldo/shared` and nothing from `@waldo/db`, `services/` or `repositories/`. A module may have no `domain/` file for a rule that has no name worth giving.
- `services/` check access, validate, call the domain for the rules and the repositories for the data, own the transaction, write the audit entry, add the signals and clear caches. They make no Prisma call and import `@waldo/db` for its types only; `withTx` and `RECORD_CHANGED` come from `packages/core/src/transaction.ts`. Mapping a row to its contract view is a service's job.
- `repositories/` hold plain exported functions, one file per aggregate or table group, with the client or transaction as first argument. There is no interface and no class. They hold no business rule, only what the database knows: the `select` and its row type, a conditional write, a lock, recognising a Prisma error. They are private: another module reaches one only when the owner's `index.ts` re-exports it (`settings` exports `openDayOf`; `service` exports `closeRoundIfServed`).

`pnpm lint:depcruise` and `pnpm lint:layers` enforce this (ARCH-002 §2).

`ctx` carries everything a use case may touch. Nothing reads globals or env:

```ts
type Ctx = {
  actor: Actor; // the guard's principal: id, name, role, grants, flags; "system" for cron
  db: Db; // Prisma client, or the transaction client inside withTx
  access: Access; // the access check with its rules (ARCH-005)
  audit: AuditWriter; // entries inside the use case's transaction (ARCH-006 §7)
  clock: Clock; // now(); apps/web/src/server/clock.ts, which tests spy on to fix it
  events: EventCollector; // realtime signals, published after commit
  payments: PaymentProvider;
  limiter: RateLimiter;
  request: AuditRequest; // request id, address and browser, for the audit entry
};
```

`packages/core/src/context.ts` holds the fields in use today; an epic adds a field when its first use case needs it.

A module calls another module only through its `index.ts`. For example, `billing` closes a bill via `service.closeBill(ctx, …)` and posts a room charge via `inn.postRoomCharge(ctx, …)`, inside the same transaction client.
