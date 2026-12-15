# Flamingo roadmap

Each epic is one OpenSpec change in `openspec/changes/`. Its `proposal.md` says why and what;
its `specs/` hold the requirements. `design.md` and `tasks.md` are written when the epic is
picked up for build (`/openspec-propose` or `openspec instructions design --change <name>`).
When an epic ships, archive it (`openspec archive <name>`) and its requirements move into
`openspec/specs/`, which then describes the live system.

Source brief: `idea-board/requirements.md`. Reference prototype: `idea-board/v0/`.

## Epics in build order

| # | Change | Capabilities | Depends on | Status |
| --- | --- | --- | --- | --- |
| 1 | [`add-staff-access`](changes/add-staff-access/) | staff-access, audit-log, live-updates | — | in progress: task groups 0 (monorepo foundation) and 1 (foundation) done |
| 2 | [`add-menu-and-venue`](changes/add-menu-and-venue/) | menu-catalog, venue-layout | 1 | design and tasks written |
| 3 | [`add-table-service`](changes/add-table-service/) | table-service, cashier-approval, station-tickets, customer-calls | 1, 2 | design and tasks written |
| 4 | [`add-bill-payment`](changes/add-bill-payment/) | bill-payment, day-close, payment-gateway | 3 | specs drafted |
| 5 | [`add-lounge-reservations`](changes/add-lounge-reservations/) | lounge-reservations | 2, 3 | specs drafted |
| 6 | [`add-inn-stays`](changes/add-inn-stays/) | room-inventory, room-bookings, guest-folio, housekeeping | 1, 4 | specs drafted |
| 7 | [`add-reporting`](changes/add-reporting/) | reporting | 1, 4, 5, 6 | specs drafted |
| 8 | [`add-public-site`](changes/add-public-site/) | public-site, booking-requests | 2, 3, 5, 6 | specs drafted |
| 9 | [`add-stock`](changes/add-stock/) | stock-control, stock-usage | 1, 2, 3 | design and tasks written; behind the `stock` flag |

Epic 5 can run in parallel with 4 once 3 is done. Epic 9 (stock, from the v2 prototype) is numbered last because it was added later; it can also start once 3 is done.

## Decisions

| ID | Decision | Epic |
| --- | --- | --- |
| OPEN-1 | Lounge reservations: no deposit, no minimum spend | 5 |
| OPEN-2 | Online booking is a request form; front desk confirms by phone | 8 |
| OPEN-3 | One nightly rate per room type | 6 |
| OPEN-4 | All tabs and bills must close before the business day closes | 3, 4 |
| OPEN-5 | End-of-day cash-up with opening float and a note for any difference | 4 |
| OPEN-6 | Telebirr / CBE Birr by provider push charge; cards by POS approval reference; manual fallback flagged for review; provider reference stored | 4, 6 |
| OPEN-7 | Password reset by admin only | 1 |
| OPEN-8 | A QR code per table, with a code that can be replaced | 8 |

## Open questions

| ID | Question | Epic |
| --- | --- | --- |
| OPEN-6a | Payment provider for mobile money: Chapa or YaGout? Specs are provider-neutral; must be chosen before epic 4 design | 4 |
| OPEN-6b | YaGout POS: integrated with the system, or standalone with typed approval codes? | 4 |
| OPEN-6c | Refunds through the provider in v1? | 4 |
| OPEN-9 | Default lounge reservation length for overlap checks (proposed 2 hours) | 5 |
| OPEN-10 | Check-in and check-out times (proposed 14:00 / 11:00) | 6 |
| OPEN-11 | SMS to guests when a request is confirmed or declined? | 8 |
| OPEN-12 | Stock tracking in v1, or switched on after opening? The brief said not in v1; it ships behind the `stock` flag either way | 9 |
| OPEN-13 | Do ticket numbers restart at B-1 / K-1 each business day? | 3 |
| OPEN-14 | Ticket hold, chase, remake and cancel (v2 prototype): add to `station-tickets` now or in a later change? | 3, 9 |

## Tech decisions

Decided in `add-staff-access/design.md`: PostgreSQL + Prisma 7 (changed from Drizzle on 2026-12-15), Better Auth, Ably live updates.

System architecture (monorepo layout, packages, API and contract pipeline, tooling) and the full data model: `docs/architecture/`.
