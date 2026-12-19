---
id: ARCH-003
title: Domain modules
status: draft
updated: 2026-12-19
---

# ARCH-003 · Domain modules

The business modules in `packages/core`, what each owns and how they call each other. The layering is DEC-0024 (proposed).

| Module      | OpenSpec epic             | Owns (Prisma models)                                                      |
| ----------- | ------------------------- | ------------------------------------------------------------------------- |
| `staff`     | 1 add-staff-access        | User (via Better Auth admin API), Notification                            |
| `settings`  | 1, 4                      | VenueSettings, BusinessDay, DayMethodTotal                                |
| `menu`      | 2 add-menu-and-venue      | MenuCategory, MenuItem, MenuServe, ServeComponent                         |
| `venue`     | 2                         | Section, DiningTable                                                      |
| `service`   | 3 add-table-service       | Bill, Round, RoundItem, Ticket, TicketCounter, TableCall                  |
| `billing`   | 4 add-bill-payment        | Adjustment, BillPart, BillPartLine, Payment, GatewayCharge, GatewayEvent  |
| `lounge`    | 5 add-lounge-reservations | Reservation                                                               |
| `inn`       | 6 add-inn-stays           | RoomType, Room, RoomStatusLog, Guest, Booking, RoomMove, Folio, FolioLine |
| `stock`     | 9 add-stock               | StockItem, StockMovement                                                  |
| `requests`  | 8 add-public-site         | BookingRequest                                                            |
| `reporting` | 7 add-reporting           | read-only queries over all of the above                                   |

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
  actor: Actor; // { id, role, name } from the session; "system" for cron
  db: Db; // Prisma client, or the transaction client inside withTx
  clock: Clock; // now(), businessDate(); fixed in tests
  events: EventCollector; // realtime signals, published after commit
  payments: PaymentProvider;
  limiter: RateLimiter;
  requestId: string;
};
```

A module calls another module only through its `index.ts`. For example, `billing` closes a bill via `service.closeBill(ctx, …)` and posts a room charge via `inn.postRoomCharge(ctx, …)`, inside the same transaction client.
