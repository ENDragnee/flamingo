# Flamingo roadmap

Each epic is one OpenSpec change in `openspec/changes/`, with an `EPIC-NN` ID in its `README.md`. Its `proposal.md` says why and what; its `specs/` hold the requirements. `design.md` (decisions `EPIC-NN/Dn`) and `tasks.md` (features `FEATURE-NNMM`) are written when the epic is picked up for build (`/openspec-propose` or `openspec instructions design --change <name>`). When an epic ships, archive it (`openspec archive <name>`) and its requirements move into `openspec/specs/`, which then describes the live system.

Progress is in [`STATUS.md`](../STATUS.md), decisions in [`docs/decisions/`](../docs/decisions/), open questions in `STATUS.md`. The ID scheme is in [`docs/README.md`](../docs/README.md).

Source brief: `idea-board/requirements.md`. Reference prototype: `idea-board/v0/`.

## Epics in build order

What each epic and feature depends on is declared in the epic itself (`depends:` in its `README.md`, `Depends on:` under each feature in `tasks.md`) and drawn in [`docs/FEATURES.md`](../docs/FEATURES.md); `pnpm docs:next` lists what can start.

| ID | Change | Capabilities |
| --- | --- | --- |
| EPIC-01 | [`add-staff-access`](changes/add-staff-access/) | staff-access, audit-log, live-updates |
| EPIC-02 | [`add-menu-and-venue`](changes/add-menu-and-venue/) | menu-catalog, venue-layout |
| EPIC-03 | [`add-table-service`](changes/add-table-service/) | table-service, cashier-approval, station-tickets, customer-calls |
| EPIC-04 | [`add-bill-payment`](changes/add-bill-payment/) | bill-payment, day-close, payment-gateway |
| EPIC-05 | [`add-lounge-reservations`](changes/add-lounge-reservations/) | lounge-reservations |
| EPIC-06 | [`add-inn-stays`](changes/add-inn-stays/) | room-inventory, room-bookings, guest-folio, housekeeping |
| EPIC-07 | [`add-reporting`](changes/add-reporting/) | reporting |
| EPIC-08 | [`add-public-site`](changes/add-public-site/) | public-site, booking-requests |
| EPIC-09 | [`add-stock`](changes/add-stock/) | stock-control, stock-usage |
| EPIC-10 | [`add-redis-infrastructure`](changes/add-redis-infrastructure/) | platform-cache, live-updates (modified) |
| EPIC-11 | [`add-module-layering`](changes/add-module-layering/) | none (layout only, DEC-0044) |

EPIC-05 can run in parallel with EPIC-04 once EPIC-03 is done. EPIC-09 (stock, from the v2 prototype) is numbered last because it was added later; it can also start once EPIC-03 is done, and ships behind the `stock` flag.
