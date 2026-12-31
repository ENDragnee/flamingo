# Design

## Context

- Epic 1 gives sign-in, roles, capabilities, audit, realtime and the conditional-write helper. Epic 2 gives the menu (items, serves, sold out), sections, tables and waiter assignment, and the orderable-menu component. The request flow (one `/api/v1` write path, signals after commit, refetch) is in ARCH-004; its sequence diagram is the approval in this epic.
- The schema in `packages/db` already holds `Bill`, `Round`, `RoundItem`, `Ticket`, `TicketCounter`, `TableCall`, `Notification` and `BusinessDay`, with these rules from `constraints.sql`: `bill_one_open_per_table`, `bill_kind_shape`, `round_reject_note`, `round_item_quantity`, `round_item_price`, `table_call_one_open`, `business_day_one_open`.
- The state machines for rounds and tickets are in ARCH-009 §4. The ticket machine there also has `preparing`, `on_hold` and `cancelled`; the specs of this epic use only `queued`, `ready` and `served` (see Non-Goals).
- The flow comes from v0 (cashier gate) and the v2 prototype (`idea-board/v2/`: bar and kitchen boards, the bartender's counter tab, "Ready for pickup").
- Screens: waiters on phones (375 px), the cashier, bar and kitchen on tablets (768 px).

## Goals / Non-Goals

**Goals:**
- The `service` module with every use case in the four specs, each checking role and row rules inside the use case.
- Race-safe state changes: two people acting on one round, ticket, call or table never produce two results.
- Database rules for what must never be wrong: one open bill per table, one draft per bill, no ticket without approval, one open call per table, ticket numbers unique per business day and station.
- Live boards for the cashier, bar, kitchen and floor, inside the 3-second budget.

**Non-Goals:**
- Payment, splits, discounts, closing bills and day close: `add-bill-payment`. This epic only opens the business day.
- Ticket "start", hold, chase, remake and cancel from the v2 prototype. The schema keeps them; the specs do not have them, and they stay out of this epic (Q-09).
- The public table page with the menu and the "Call waiter" button: `add-public-site`. This epic builds the call API it uses.
- Stock use when a ticket is ready: `add-stock` plugs into the ready use case.

## Decisions

### D1. The `service` module and its rules
- `packages/core/src/service/` owns `Bill`, `Round`, `RoundItem`, `Ticket`, `TicketCounter` and `TableCall`. `domain/` holds pure functions: `canOpenOnTable(actor, table)`, `canSend(round)`, `splitByStation(items)`, `boardStatus(rounds, tickets)`, `isLate(ticket, now, minutes)`.
- Capability keys: `bill.open` (waiter), `bill.open-tab` (waiter, bartender), `round.send` (waiter, bartender), `round.approve` (cashier), `ticket.advance:bar` (bartender), `ticket.advance:kitchen` (kitchen), `ticket.serve` (waiter, bartender), `call.attend` (waiter), `day.open` (cashier). Admin has all through `*`.
- Row rules in the domain, on top of capabilities:
  - A waiter opens a bill only on a table assigned to them or unassigned.
  - A bartender may use only unassigned tables when moving a tab.
  - Only the bill's owner changes drafts, sends rounds, edits rejected rounds, marks served and moves a tab.
  - "Serve at the counter" needs the bartender to own the tab.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0028, FEATURE-0301 (PR #44):* The capability keys above became DEC-0028 permissions (`packages/capabilities/src/permissions.ts`), granted in `system-roles.ts` and by the migration `service_permissions`; admin has all through `*`. `bill.open` is `service.bill.open` (waiter); `bill.open-tab` is `service.bill.open-tab` (waiter, bartender: open a tab, move a tab to a table); `round.send` is `service.round.send` (waiter, bartender: draft lines, send, edit a rejected round); `round.approve` is `service.round.approve` (cashier: the queue, approve, reject); `ticket.advance:bar` and `:kitchen` are `service.ticket.advance` with scopes `bar` and `kitchen` (bartender `bar`, kitchen `kitchen`: the station queue, mark ready, counter serve), checked in the ticket's station scope; `ticket.serve` is `service.ticket.serve` (waiter, bartender: mark served); `call.attend` is `service.call.attend` (waiter: the calls list, attend); `day.open` is `settings.day.open` (cashier, D2). A use case checks the permission first, then the row rules.
- *2026-12-26, the user's decision, FEATURE-0301 (PR #44):* Admin holds the permissions but is not the owner, so admin cannot change drafts, send, edit rejected rounds, mark served or move a tab on someone else's bill (v0 let admin act on any bill).

### D2. A bill needs an open business day
- `Bill.businessDayId` is required, so a bill cannot exist without a day. This epic adds `settings.openDay(ctx, { openingFloat })` for the cashier, which is the "Opening float" requirement of `add-bill-payment`'s day-close spec. `business_day_one_open` makes a second open day impossible.
- Opening a bill with no open day returns `day_not_open`, shown as "The day has not been opened yet. Ask the cashier."
- `add-bill-payment` adds the day close. Until then a day opened in development is closed by a seed script.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0309 task 9.1:* Until the day close exists, `pnpm db:seed` opens a demo day on a database that has never had one; no seed script closes days.
- *2026-12-26, FEATURE-0302 (PR #45):* `day_not_open` is a `conflict` with `details.reason = "day_not_open"`, not a new error code. `businessDate` is the date in `VenueSettings.timezone`. `GET /api/v1/day` is readable by whoever opens the day or opens bills. Opening a bill or tab is not audited, as approval is not (D5).
- *2026-12-31, the user's choice, FEATURE-0708 (8.1):* whoever holds `reporting.report.view` may read `GET /api/v1/day` too, because the reports' presets count from the open day's date (EPIC-07/D3). The answer is the whole day, so they also see its opening float and who opened it. While the `reporting` flag is off, that permission does not open it.

### D3. Opening bills and tabs
- **Table bill:** look for the open bill on the table and return it if found. Otherwise insert one. If the insert hits `bill_one_open_per_table` (`P2002`) because another waiter opened it at the same moment, read the winner's bill and return it, which is the "Table already has a bill" scenario.
- **Tab:** `kind = tab`, `tabName` required (`bill_kind_shape`), owner = the actor.
- **Move a tab to a table:** a conditional update `SET kind = 'table', "tableId" = $t WHERE id = $b AND kind = 'tab' AND status = 'open' AND "ownerId" = $actor`. A `bill_one_open_per_table` violation means the table is no longer free and returns "That table already has a bill". Rounds stay on the bill, so they carry over without copying.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0302 (PR #45):* A table the actor may not use (assigned to another waiter, or assigned at all for a bartender's move) is `forbidden` with `details.reason = "table_locked"`.

### D4. Drafts, send and the price snapshot
- **One draft per bill.** A new migration adds `CREATE UNIQUE INDEX round_one_draft_per_bill ON "Round" ("billId") WHERE status = 'draft'`. Adding an item appends to the bill's draft or creates it. `seq` is the bill's next number, taken under `SELECT … FOR UPDATE` on the bill row.
- Draft lines are free to change. Removing the last line deletes the draft round; drafts have no history worth keeping.
- **Send** is a conditional update `draft → pending` that also:
  - refuses an empty draft;
  - refuses a line whose item is sold out or hidden, or whose serve is retired, listing those lines;
  - compares each line's copied `itemName`, `serveName`, `station` and `unitPrice` with the current serve. If a price changed, it updates the draft's lines, does not send, and returns `prices_changed` with the old and new prices. The waiter sees the change and sends again.
- That is how the spec's "a new price applies only to items sent to the cashier after the change" holds: the price the cashier approves is always the current one, and after send the copy never changes.
- **Edit a rejected round:** a conditional update `rejected → draft`. If the bill already has another draft, `round_one_draft_per_bill` refuses it and the owner is told "Send or clear the current round first".

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0303 (PR #48):* Adding the same serve with the same note again raises that line's quantity instead of adding a line. Send also refreshes a line's copied name and station silently; only a price change stops it (`prices_changed`). A sold-out, hidden or retired line is a 409 with `details.reason = "unavailable"`. Sending clears the round's earlier rejection. Draft edits send no signal: only the owner sees a draft. Editing a rejected round sends `round.changed` on `floor` (D9).

### D5. Approval creates the tickets
- As in the architecture's sequence diagram: in one transaction, a conditional update `pending → approved` (zero rows means "This record was already handled"), then per station in the round: `UPDATE "TicketCounter" SET last = last + 1 WHERE station = $s RETURNING last`, insert the `Ticket`, and set `RoundItem.ticketId` for that station's lines.
- The counter row lock serializes numbering per station, so numbers count up with no gaps from rolled-back approvals (the counter update rolls back too). `Ticket(station, number)` is unique as a backstop.
- **No ticket without approval** is a database rule too. A new migration adds a `BEFORE INSERT` trigger on `Ticket` that raises unless the round's status is `approved`. The approval updates the round first, so its own inserts pass.
- **Reject:** a conditional update `pending → rejected` with the reason. `round_reject_note` enforces the note for "other", and the domain gives the field message first. It writes `round.rejected` to the audit log and notifies the owner.
- Approval is not audited: it happens hundreds of times a day, and the round itself records who decided and when (`decidedById`, `decidedAt`).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0034, FEATURE-0301 (PR #44):* **Numbers restart each business day:** B-1 and K-1 are the first tickets of every day. `TicketCounter` is keyed by `(businessDayId, station)`, and the next number is one statement, `INSERT INTO "TicketCounter" ("businessDayId", station, last) VALUES ($d, $s, 1) ON CONFLICT ("businessDayId", station) DO UPDATE SET last = "TicketCounter".last + 1 RETURNING last`, in place of the `UPDATE … WHERE station = $s` above. A new day needs no counter rows first. The row lock serializes numbering per day and station, with no gaps from rolled-back approvals. The backstop is `Ticket(businessDayId, station, number)` unique, and each ticket carries the bill's `businessDayId`.
- *2026-12-26, FEATURE-0301 (PR #44):* The trigger is named `ticket_needs_approved_round`, and it also raises unless the ticket's `businessDayId` is its bill's.
- *2026-12-26, FEATURE-0304 (PR #49):* Approve returns the `RoundView`, whose lines carry their `ticketId`. A mixed round makes its bar ticket before its kitchen ticket. The losing decision of two gets "This round was already handled". The reject notification reads "{bill}: round {n} was sent back", with the reason (and the note, when there is one) as its body. The `round.rejected` audit entry has `before.status` and `after { status, reason, note }`.

### D6. Tickets: ready, served, counter serve, late
- **Ready:** a conditional update `queued → ready` with `readyAt`, by a role holding `ticket.advance:<station>`. It notifies the bill's owner unless the owner is the one marking it ready.
- **Served:** a conditional update `ready → served` by the bill's owner. In the same transaction, `UPDATE "Round" SET status = 'served' WHERE id = $r AND status = 'approved' AND NOT EXISTS (unserved tickets)` closes the round when its last ticket is served.
- **Counter serve:** a conditional update `queued|ready → served` for a bar ticket on a tab the bartender owns, setting `readyAt` and `servedAt` together.
- **Stock hook:** ready and counter serve call `stock.useForTicket` inside their transaction once `add-stock` exists. With the `stock` flag off it does nothing.
- **Late:** not stored. `isLate = now − approvedAt > VenueSettings.lateTicketMinutes` (15 by default). The station board re-renders every 30 seconds, so a ticket turns late without a refetch.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0028, FEATURE-0301 (PR #44):* Ready needs `service.ticket.advance` in the ticket's station scope, not `ticket.advance:<station>`.
- *2026-12-26, FEATURE-0305 (PR #50):* The ready notification reads "Table {label}: B-{n} is ready for pickup" (a tab shows its name). The station scope is checked in the use case, behind `requirePrincipal`, as the menu's sold out is. Counter serve closes the round too when its last ticket is served, like Served, and sends `round.changed` when it does (D9).
- *2026-12-29, EPIC-09 FEATURE-0901 (PR #125), FEATURE-0904 (PR #131):* the stock hook is not a call to `stock.useForTicket`: `service` never imports `stock`. Ready, counter serve, adding a draft line and sending a round call `ServiceHooks` (`ticketPrepared`, `servingsLeft`, in `service/services/hooks.ts`), which `createCore({ stockTracking })` binds to `stock` (EPIC-09/D2), and the app calls those use cases through `core.service` (`apps/web/src/server/core.ts`). Stock is used at the ticket's first `readyAt`. With the `stock` flag off the hooks do nothing.

### D7. Notifications and calls
- `Notification` rows for `round_rejected`, `ticket_ready` and `table_call` (for the assigned waiter), each with an `href` to the bill or table. They stay until dismissed (`dismissedAt`). A signal on `user:{id}` makes the recipient's inbox refetch.
- **Guest call:** `POST /api/public/tables/{qrCode}/call`, rate-limited per IP. An unknown code returns 404. An insert that hits `table_call_one_open` returns the same "A waiter is on the way" answer, which is the "Table already calling" scenario.
- **Routing:** with an assigned waiter, a notification for that waiter. Without one, no per-person row: the call shows in the shared calls list of every signed-in waiter, through the `floor` topic. "Waiters on shift" means signed in, as proposed in an open question (answered by DEC-0035).
- **Attend:** a conditional update `open → attended` (the loser gets "This record was already handled"), which also dismisses the table-call notification, then the client opens the table.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, DEC-0035, FEATURE-0301 (PR #44):* "Waiters on shift" means signed in: an active account with a session that has not expired.
- *2026-12-26, FEATURE-0301 (PR #44):* **The notification service** is in the `staff` module, which owns `Notification` (ARCH-003). `listNotifications(ctx)` gives the caller's undismissed ones, newest first; `dismissNotification(ctx, id)` is a conditional update on the caller's own row. Other modules call it through `@waldo/core/staff`.
- *2026-12-26, FEATURE-0307 (PR #46):* Any waiter may attend any call. Attend returns the call, and the client opens `call.table.id`. A table-call notification links to `/floor`, where the calls list is. The guest call is limited to 10 a minute per IP; its `Idempotency-Key` is scoped to `ip:{address}`, as it has no staff caller.
- *2026-12-26, DEC-0039, Redis work (PR #52):* The signal on `user:{id}` carries the notification, so the recipient's open inbox updates without a refetch. `notifier(ctx).notify(tx, input)` writes the row inside the caller's transaction and adds that signal there; the outbox sends it once the transaction has committed, so a rolled-back write sends nothing. The caller awaits `cleared()` after the commit, which clears the recipients' cached inboxes.

### D8. Read models for the boards
- **Table board** (`service.tableBoard`): every live table by section with free or occupied, assigned waiter, open bill total and one status. The status is the most urgent of the bill's rounds and tickets in this order: Ready to serve, Sent back, Awaiting cashier, Preparing, Not sent, Seated. An open call shows as a separate badge.
- **Bill total on the board** is the sum of lines of approved and served rounds. The bill screen also shows "Not yet approved" for pending rounds, as the v2 prototype did. Discounts arrive with epic 4.
- **Approval queue:** pending rounds by `sentAt`, with bill label, owner, lines and subtotal.
- **Station queue:** tickets of one station that are queued, then "Ready for pickup", then served in the last two hours, using the `Kanban` component from `@waldo/ui`.
- **Open tabs:** owner, total and time open.
- All five are plain queries over the existing indexes (`Round(status, sentAt)`, `Ticket(station, status, approvedAt)`, `Bill(status, kind)`).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0306 (PR #51):* The board and the tabs list are readable with `service.bill.open`, `service.bill.open-tab` or `service.round.approve`. The board's "Preparing" counts queued, preparing and on-hold tickets, and ranks above a new draft (Not sent).
- *2026-12-29, FEATURE-0305, task 5.6:* `@waldo/ui` has no `Kanban` component and the station screens do not add one: at 768 px three columns are too narrow for a ticket, so the three stages are sections one under the other, as in v4.
- *2026-12-30, FEATURE-0306 (PR #138):* **The bill shows each round's tickets.** `Round` (in `GET /bills/{id}` and every answer that carries a bill or a round, the approval queue, approve and reject included) has `tickets`: `{ id, station, label ("B-12"), status, readyAt, servedAt }`, bar before kitchen, read with the bill (`ROUND_SELECT`), not one query per round. It is empty until approval (D5), so a draft, pending or rejected round has none. A cancelled ticket stays in the list with its status, so every line's `ticketId` names one of them and a voided bill shows what was cancelled; the bill screen offers "Mark served" only on `ready` ones (D10).

### D9. Signals and idempotency
| Action | Topics |
| --- | --- |
| Open bill or tab, move tab | `floor`, `cashier` |
| Send round | `cashier`, `floor` |
| Approve | `cashier`, `floor`, plus `bar` and/or `kitchen` |
| Reject | `cashier`, `floor`, `user:{owner}` |
| Ready | the station, `floor`, `user:{owner}` |
| Served, counter serve | the station, `floor` |
| Call, attend | `floor`, `user:{assigned waiter}` |

- Send, approve, reject, ready, served, counter serve, attend and the public call accept an `Idempotency-Key`, so a retry over weak Wi-Fi replays the first answer instead of failing with "already handled".

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-26, FEATURE-0301 (PR #44):* Two more rows: open the day signals `cashier` and `floor`; a notification written or dismissed signals `user:{recipient}`. The signals (`@waldo/contracts` `realtime.ts`) are `bill.changed`, `round.changed`, `ticket.changed`, `call.changed`, `day.changed` and `notification.changed`, each `{ type, id }`. Approval sends `round.changed` on `cashier` and `floor` and `ticket.changed` on each station that got a ticket. **How idempotency works:** the route adds `idempotent(deps.idempotency, …)` from `@waldo/api` after its permission middleware; the first answer to a key from one caller is stored and replayed with `Idempotent-Replayed: true`; the same key with a different request is refused (`validation`), and a repeat while the first still runs gets `conflict`. 5xx answers are not stored. Answers expire after 24 hours.
- *2026-12-26, FEATURE-0305 and FEATURE-0306 (PRs #50, #51):* Served and counter serve also send `round.changed` on `cashier` and `floor` when they close the round. Editing a rejected round signals `floor`.
- *2026-12-26, DEC-0038, Redis work (PR #52):* The answers are kept in Redis when it is on, and in the `IdempotencyKey` table otherwise (DEC-0036's Postgres-only store is superseded).
- *2026-12-26, DEC-0039, Redis work (PR #52):* On `user:{id}`, `notification.changed` carries the notification and `call.changed` the call; shared topics stay `{ type, id }`. Signals go through the outbox and are delivered at least once.
- *2026-12-30, the user's request, after FEATURE-0306:* Bartenders do not hear `floor`, so what others do to their own tab did not reach its open bill. The bill's owner now also hears, on `user:{owner}`: `round.changed` when a round is approved, `ticket.changed` when a ticket is marked served (for the owner's other devices), and `bill.changed` when the bill is paid or voided (EPIC-04/D14). Each is sent once per write and is a plain `{ type, id }`, which the screen answers by reading the bill again. Bartenders still do not hear `floor`.

### D10. Screens
- `/floor` (waiter, 375 px): table board by section, open tabs, calls, inbox.
- `/floor/bills/[id]` (waiter and bartender): orderable menu from epic 2, the draft, rounds with their status, "Send to cashier", "Mark served" on ready tickets, rejection reasons with "Edit".
- `/cashier` (768 px): "Open the day" when no day is open, then the approval queue with approve and reject (reason chips, note for "Other").
- `/station/bar` and `/station/kitchen` (768 px): the queue with the late highlight and "Ready", the "Ready for pickup" list, "Serve" for the bartender's own tabs, and the sold-out list from epic 2.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, the user's decision, FEATURE-0306 (tasks 6.6 to 6.8):* `/station/bar` also has the open tabs, with "Open a tab" and "Move to a table" on the person's own, between the tickets and the sold-out list, for whoever holds `service.bill.open-tab`: bartenders have no `/floor`, and the "Bartender opens a tab at the counter" scenario needs a screen. The `bar` topic carries no `bill.changed` (D9), so a tab someone else opens or moves shows there only at the next read; the bartender's own actions show at once.
- *2026-12-30, the user's decision, FEATURE-0307 (task 7.5):* the inbox is not only on `/floor`: it is at the top of every staff screen, as v4 has it (`notesV`), for every role. Bartenders have no `/floor` and are notified about their own tabs, and a waiter needs it while on a bill. A notification is a link only where its reader can go: a page they may not open, or one not built yet, shows as text.

## Risks / Trade-offs

- **[The cashier gate slows service at peak]** → It is a product decision (v0, kept by the client). The queue is one tap per round, and signals reach the cashier within 3 seconds. Reporting can show time from send to approval later.
- **[A trigger on `Ticket` hides a rule from Prisma readers]** → It is named, commented in the migration, and covered by a DB test. Its error maps to a 500, since only a bug reaches it.
- **[Price changed between add and send]** → The waiter is stopped once with the new price. Better than the cashier approving a price the menu no longer has.
- **[Notification rows grow]** → Dismissed ones older than 7 days are deleted by the daily `cleanup` job (ARCH-006 §6).
- **[Calls from unassigned tables have no per-person record]** → The shared list shows them to every signed-in waiter, and attending closes the call for all. A shift roster would allow targeted alerts later through a new DEC that supersedes DEC-0035.

## Migration Plan

1. Migrations made with `--create-only`: `table_service` adds `round_one_draft_per_bill`, the `ticket_needs_approved_round` trigger, `Ticket.businessDayId` and the per-day `TicketCounter` key (DEC-0034); `service_permissions` grants D1's permissions; `idempotency_keys` adds the `IdempotencyKey` table (D9). Everything else is in `init`.
2. `pnpm db:seed` opens a business day and adds a few open bills and tickets from the v2 prototype, so every board has data in development.
3. Rollback: deploy the previous build. The index and trigger only refuse states that the previous build never creates.

## Open Questions

- Ticket numbers per day: answered, they restart each business day (DEC-0034).
- Hold, chase, remake and cancel (Q-09): they stay out of this epic. The schema keeps their columns; a later change adds them to `station-tickets` once Q-09 is answered.
- Admin's reach over bills: closed. Only the bill's owner sends rounds, edits drafts, marks served and moves a tab (D1).
