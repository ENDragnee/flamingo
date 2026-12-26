# Status

The one place progress is tracked. The plan is [`openspec/roadmap.md`](openspec/roadmap.md), and each epic's `tasks.md` has the checkboxes. IDs are explained in [`docs/README.md`](docs/README.md); `pnpm docs <ID>` finds any of them.

**Last updated:** 2026-12-26

## Now

- **Active epic:** EPIC-02 (`add-menu-and-venue`). EPIC-01 is done: every task is ticked and it is ready to archive.
- **Design:** screens follow the v4 prototype (DEC-0031); `@waldo/ui` carries its tokens and role colours. Its screens that no epic plans show a placeholder.
- **Done:** FEATURE-0201 (schema and permissions). The design now uses DEC-0028's permissions: `menu.item.manage`, `menu.item.mark-sold-out` (scopes `bar` and `kitchen`), `menu.item.view`, `venue.table.manage` and `venue.table.assign` (EPIC-02/D1), granted to the system roles by a migration. Sections are soft-removed with `Section.removedAt` and `section_name_live` (EPIC-02/D8). `@waldo/contracts` has `menu.ts` and `venue.ts`, the `menu.changed` and `venue.changed` signals (published on `floor`, `cashier`, `bar` and `kitchen`, EPIC-02/D5) and the `menu.available` audit action.
- **Menu lane:** FEATURE-0202 (categories) done: the `menu` module in `@waldo/core` with add, rename, one level of nesting (EPIC-02/D3) and reorder, and `/api/v1/menu/categories`. FEATURE-0203 (items, serves and prices) done: items with at least one serve ("Regular" when given one price, EPIC-02/D2), serves added, renamed, reordered and retired (never the last live one), price changes with the version check and `menu.price-changed`, and `parseEtb` in `@waldo/shared` for typed ETB. FEATURE-0204 (sold out, hide and delete) done: sold out and available by the item's station grant (`menu.item.mark-sold-out`, `manual` only), hide and show, and delete with `P2003` mapped to an error that offers "Hide from menu" (EPIC-02/D4). FEATURE-0205 backend (5.1, 5.2) done: `GET /api/v1/menu` (`menu.item.view`) gives the orderable menu, every menu write signals `menu.changed` after commit, and the app marks the `menu` cache tag stale (EPIC-02/D5). The two-browser check of 5.2 (sold out shows on another screen within 3 seconds) is covered by a server test against the memory realtime; its Playwright check waits for the screens (5.3, FEATURE-0208). The menu lane's backend is done; 5.3 is frontend.
- **Done:** FEATURE-0206 (sections and tables). `packages/core/src/venue` and `/api/v1/venue/sections` and `/venue/tables`: add, rename, reorder and soft-remove sections (refused while they have live tables), add, edit and move tables with a random `qrCode`, and soft-remove them (refused with an open bill or a booked or seated reservation that has not ended by the database's clock; the table list says `removable`). Each write is audited (`venue.section-*`, `venue.table-*`) and signals `venue.changed` after commit.
- **Done:** FEATURE-0207 (waiter assignment). `PUT /api/v1/venue/tables/{id}/waiter` gives a table to an active waiter (role `waiter`, not deactivated) or unassigns it, and `POST /venue/tables/share-evenly` shares every live table between the active waiters in blocks of neighbouring tables (EPIC-02/D9), both behind `venue.table.assign`. Deactivating a waiter or changing their role unassigns their tables in the same transaction, through the `waiterRoleLost` listener `createCore()` registers (EPIC-02/D10).
- **FEATURE-0209:** 9.1 (seed data) done: `pnpm db:seed` loads the v2 menu (14 categories, 46 items, 65 serves), 4 sections and 15 tables with random QR codes; it matches rows on their natural keys and adds only what is missing, so a second run changes nothing (`apps/web/tests/server/demo-seed.test.ts`). 9.2 (the full check) waits for the screens.
- **EPIC-03, FEATURE-0301** (schema, permissions and contracts) done: the `table_service` migration adds `round_one_draft_per_bill`, the `ticket_needs_approved_round` trigger and ticket numbers per business day and station (DEC-0034); `service_permissions` grants EPIC-03/D1's permissions (`service.bill.open-tab`, `service.round.send`, `service.ticket.serve`, `service.call.attend`, `settings.day.open`); `@waldo/contracts` has `service.ts`, `day.ts`, `notifications.ts` and the table service signals (D9). Shared pieces for the next features: `ctx.clock`, the notification service in `@waldo/core/staff` (`notifier`, `listNotifications`, `dismissNotification`) and `idempotent()` in `@waldo/api` over the `IdempotencyKey` table (DEC-0036). DEC-0035 settles who counts as a waiter on shift. Next: FEATURE-0302 (business day and bills) and FEATURE-0307 (notifications and calls).
- **Next:** the backend of FEATURE-0201 to 0207 and the seed (9.1) are done. Left in EPIC-02: the screens (5.3 and FEATURE-0208, frontend) and the full check (9.2).

## Epics

| Epic    | Change                    | State                                             |
| ------- | ------------------------- | ------------------------------------------------- |
| EPIC-01 | `add-staff-access`        | Done: every task ticked; ready to archive         |
| EPIC-02 | `add-menu-and-venue`      | In progress: FEATURE-0201 done                    |
| EPIC-03 | `add-table-service`       | In progress: FEATURE-0301 done                    |
| EPIC-04 | `add-bill-payment`        | Specs drafted; needs Q-01 before design           |
| EPIC-05 | `add-lounge-reservations` | Specs drafted                                     |
| EPIC-06 | `add-inn-stays`           | Specs drafted                                     |
| EPIC-07 | `add-reporting`           | Specs drafted                                     |
| EPIC-08 | `add-public-site`         | Specs drafted                                     |
| EPIC-09 | `add-stock`               | Design and tasks written; behind the `stock` flag |

## Blockers

None.

## Waiting on you

### Decisions to confirm

| Decision                                                                          | Status   |
| --------------------------------------------------------------------------------- | -------- |
| DEC-0024: use cases call Prisma directly; ports only where there are two adapters | Proposed |

### Open questions

Once a question is answered, its answer becomes a DEC record (`pnpm docs:new dec "…"`, with `answers: Q-NN`) and the row is deleted. Q numbers are not reused.

| ID   | Question                                                                                                      | Epics                     | Proposed answer or note                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------- |
| Q-01 | Which payment provider charges mobile money: Chapa or YaGout?                                                 | EPIC-04, EPIC-06          | Specs are provider-neutral; must be chosen before EPIC-04 design                            |
| Q-02 | Is the YaGout POS integrated with the system, or standalone with typed approval codes?                        | EPIC-04                   | Standalone works today (DEC-0010); integrated becomes another adapter                       |
| Q-03 | Are refunds made through the provider in v1?                                                                  | EPIC-04                   | Payment has no refund path yet; likely a `Refund` model linked to Payment and GatewayCharge |
| Q-04 | What is the default lounge reservation length for overlap checks?                                             | EPIC-05                   | 2 hours                                                                                     |
| Q-05 | What are the check-in and check-out times?                                                                    | EPIC-06                   | 14:00 and 11:00                                                                             |
| Q-06 | Do guests get an SMS when a request is confirmed or declined?                                                 | EPIC-08                   | —                                                                                           |
| Q-07 | Is stock tracking in v1, or switched on after opening?                                                        | EPIC-09                   | The brief said not in v1; it ships behind the `stock` flag either way                       |
| Q-09 | Are ticket hold, chase, remake and cancel (v2 prototype) added to `station-tickets` now or in a later change? | EPIC-03, EPIC-09          | —                                                                                           |
| Q-10 | Is M-Pesa a payment method? It is in the v2 prototype but not in the brief                                    | EPIC-04                   | In the `PaymentMethod` enum behind the `mpesa` flag                                         |
| Q-11 | Do website room requests take a deposit (v2 prototype)? It conflicts with DEC-0006                            | EPIC-08                   | Not modelled                                                                                |
| Q-13 | Are reused packages copied into `@waldo/*`, or shared from one registry?                                      | —                         | Copied today; a registry avoids drift but couples releases                                  |
| Q-14 | Which v4 behaviours that differ from the specs should replace them (list in DEC-0031)?                        | EPIC-03, EPIC-04, EPIC-05 | The specs stay; each change is its own DEC                                                  |
