---
id: ARCH-003
title: Domain modules
status: draft
updated: 2026-12-26
---

# ARCH-003 · Domain modules

The business modules in `packages/core`, what each owns and how they call each other. The layering is DEC-0024 (proposed).

| Module      | OpenSpec epic             | Owns (Prisma models)                                                       |
| ----------- | ------------------------- | -------------------------------------------------------------------------- |
| `staff`     | 1 add-staff-access        | User, Role, RolePermission, Notification                                   |
| `settings`  | 1, 4                      | FeatureFlag, FeatureFlagTarget, VenueSettings, BusinessDay, DayMethodTotal |
| `menu`      | 2 add-menu-and-venue      | MenuCategory, MenuItem, MenuServe, ServeComponent                          |
| `venue`     | 2                         | Section, DiningTable                                                       |
| `service`   | 3 add-table-service       | Bill, Round, RoundItem, Ticket, TicketCounter, TableCall                   |
| `billing`   | 4 add-bill-payment        | Adjustment, BillPart, BillPartLine, Payment, GatewayCharge, GatewayEvent   |
| `lounge`    | 5 add-lounge-reservations | Reservation                                                                |
| `inn`       | 6 add-inn-stays           | RoomType, Room, RoomStatusLog, Guest, Booking, RoomMove, Folio, FolioLine  |
| `stock`     | 9 add-stock               | StockItem, StockMovement                                                   |
| `requests`  | 8 add-public-site         | BookingRequest                                                             |
| `reporting` | 7 add-reporting           | read-only queries over all of the above                                    |

`staff`, `settings`, `menu`, `venue`, `service` and `billing` are required. `lounge`, `inn`, `stock`, `requests` and `reporting` are switchable: each follows a feature flag, and while it is off every permission in it is refused and its screens are hidden (DEC-0028, ARCH-005).

Built so far: the feature-flag use cases in `settings`, and the staff-account use cases in `staff` (list, add, edit, deactivate, reactivate, password reset) with its rules in `staff/domain/access-rules.ts`.
In `staff`, the notification service (EPIC-03/D7): `notifier(ctx)` writes and dismisses `Notification` rows inside another module's transaction and adds their `user:{recipient}` signals there, carrying the notification (DEC-0039); the caller awaits `cleared()` after the commit, which clears each recipient's cached inbox. `listNotifications` and `dismissNotification` are the caller's own inbox; the first reads through the inbox cache, the second clears it. `GuestCtx` has `cache` too, because the guest call notifies a waiter.
In `venue`: sections and tables (add, rename, reorder, move, soft removal; FEATURE-0206), and waiter assignment and "Share evenly" (FEATURE-0207).
In `service` (EPIC-03): bills and tabs, rounds, approval, station tickets, serving, the table board and open tabs, and guest calls, all served as `@waldo/core/service`. `settings` exports `openDayOf` for it, and the business day use cases (`openDay`, `currentDay`).
`createCore()` (`packages/core/src/core.ts`, exported as `@waldo/core`) wires listeners between modules once at start-up, so no two modules import each other: `staff` runs the `waiterRoleLost` listeners inside its deactivate and role-change transactions, and `venue.unassignWaiter` is registered there (EPIC-02/D10). The use cases that run listeners (`core.staff.update`, `core.staff.deactivate`) are called through it.
Each module has the same shape:

```text
packages/core/src/service/
├── domain/            pure TypeScript: state machines, money math, rules. Unit-tested without a DB.
│   ├── round.ts         canSend(), canApprove(), splitByStation()
│   └── ticket.ts        transitions + "late after N minutes"
├── application/       use cases: (ctx, input) → Result<output, DomainError>
│   ├── approve-round.ts
│   └── queries.ts       read models for boards and lists
├── infrastructure/    Prisma queries for this module only
└── index.ts           public surface: use cases, queries, types
```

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
