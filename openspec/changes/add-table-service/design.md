# Design

## Context

- Epic 1 gives sign-in, roles, capabilities, audit, realtime and the conditional-write helper. Epic 2 gives the menu (items, serves, sold out), sections, tables and waiter assignment, and the orderable-menu component. The request flow (one `/api/v1` write path, signals after commit, refetch) is in `docs/architecture/README.md` §6; its sequence diagram is the approval in this epic.
- The schema in `packages/db` already holds `Bill`, `Round`, `RoundItem`, `Ticket`, `TicketCounter`, `TableCall`, `Notification` and `BusinessDay`, with these rules from `constraints.sql`: `bill_one_open_per_table`, `bill_kind_shape`, `round_reject_note`, `round_item_quantity`, `round_item_price`, `table_call_one_open`, `business_day_one_open`.
- The state machines for rounds and tickets are in `docs/architecture/data-model.md` §4. The ticket machine there also has `preparing`, `on_hold` and `cancelled`; the specs of this epic use only `queued`, `ready` and `served` (see Non-Goals).
- The flow comes from v0 (cashier gate) and the v2 prototype (`idea-board/v2/`: bar and kitchen boards, the bartender's counter tab, "Ready for pickup").
- Screens: waiters on phones (375 px), the cashier, bar and kitchen on tablets (768 px).

## Goals / Non-Goals

**Goals:**
- The `service` module with every use case in the four specs, each checking role and row rules inside the use case.
- Race-safe state changes: two people acting on one round, ticket, call or table never produce two results.
- Database rules for what must never be wrong: one open bill per table, one draft per bill, no ticket without approval, one open call per table, ticket numbers unique per station.
- Live boards for the cashier, bar, kitchen and floor, inside the 3-second budget.

**Non-Goals:**
- Payment, splits, discounts, closing bills and day close: `add-bill-payment`. This epic only opens the business day.
- Ticket "start", hold, chase, remake and cancel from the v2 prototype. The schema keeps them; the specs do not have them yet (see Open Questions in `proposal.md`).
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

### D2. A bill needs an open business day
- `Bill.businessDayId` is required, so a bill cannot exist without a day. This epic adds `settings.openDay(ctx, { openingFloat })` for the cashier, which is the "Opening float" requirement of `add-bill-payment`'s day-close spec. `business_day_one_open` makes a second open day impossible.
- Opening a bill with no open day returns `day_not_open`, shown as "The day has not been opened yet. Ask the cashier."
- `add-bill-payment` adds the day close. Until then a day opened in development is closed by a seed script.

### D3. Opening bills and tabs
- **Table bill:** look for the open bill on the table and return it if found. Otherwise insert one. If the insert hits `bill_one_open_per_table` (`P2002`) because another waiter opened it at the same moment, read the winner's bill and return it, which is the "Table already has a bill" scenario.
- **Tab:** `kind = tab`, `tabName` required (`bill_kind_shape`), owner = the actor.
- **Move a tab to a table:** a conditional update `SET kind = 'table', "tableId" = $t WHERE id = $b AND kind = 'tab' AND status = 'open' AND "ownerId" = $actor`. A `bill_one_open_per_table` violation means the table is no longer free and returns "That table already has a bill". Rounds stay on the bill, so they carry over without copying.

### D4. Drafts, send and the price snapshot
- **One draft per bill.** A new migration adds `CREATE UNIQUE INDEX round_one_draft_per_bill ON "Round" ("billId") WHERE status = 'draft'`. Adding an item appends to the bill's draft or creates it. `seq` is the bill's next number, taken under `SELECT … FOR UPDATE` on the bill row.
- Draft lines are free to change. Removing the last line deletes the draft round; drafts have no history worth keeping.
- **Send** is a conditional update `draft → pending` that also:
  - refuses an empty draft;
  - refuses a line whose item is sold out or hidden, or whose serve is retired, listing those lines;
  - compares each line's copied `itemName`, `serveName`, `station` and `unitPrice` with the current serve. If a price changed, it updates the draft's lines, does not send, and returns `prices_changed` with the old and new prices. The waiter sees the change and sends again.
- That is how the spec's "a new price applies only to items sent to the cashier after the change" holds: the price the cashier approves is always the current one, and after send the copy never changes.
- **Edit a rejected round:** a conditional update `rejected → draft`. If the bill already has another draft, `round_one_draft_per_bill` refuses it and the owner is told "Send or clear the current round first".

### D5. Approval creates the tickets
- As in the architecture's sequence diagram: in one transaction, a conditional update `pending → approved` (zero rows means "This record was already handled"), then per station in the round: `UPDATE "TicketCounter" SET last = last + 1 WHERE station = $s RETURNING last`, insert the `Ticket`, and set `RoundItem.ticketId` for that station's lines.
- The counter row lock serializes numbering per station, so numbers count up with no gaps from rolled-back approvals (the counter update rolls back too). `Ticket(station, number)` is unique as a backstop.
- **No ticket without approval** is a database rule too. A new migration adds a `BEFORE INSERT` trigger on `Ticket` that raises unless the round's status is `approved`. The approval updates the round first, so its own inserts pass.
- **Reject:** a conditional update `pending → rejected` with the reason. `round_reject_note` enforces the note for "other", and the domain gives the field message first. It writes `round.rejected` to the audit log and notifies the owner.
- Approval is not audited: it happens hundreds of times a day, and the round itself records who decided and when (`decidedById`, `decidedAt`).

### D6. Tickets: ready, served, counter serve, late
- **Ready:** a conditional update `queued → ready` with `readyAt`, by a role holding `ticket.advance:<station>`. It notifies the bill's owner unless the owner is the one marking it ready.
- **Served:** a conditional update `ready → served` by the bill's owner. In the same transaction, `UPDATE "Round" SET status = 'served' WHERE id = $r AND status = 'approved' AND NOT EXISTS (unserved tickets)` closes the round when its last ticket is served.
- **Counter serve:** a conditional update `queued|ready → served` for a bar ticket on a tab the bartender owns, setting `readyAt` and `servedAt` together.
- **Stock hook:** ready and counter serve call `stock.useForTicket` inside their transaction once `add-stock` exists. With the `stock` flag off it does nothing.
- **Late:** not stored. `isLate = now − approvedAt > VenueSettings.lateTicketMinutes` (15 by default). The station board re-renders every 30 seconds, so a ticket turns late without a refetch.

### D7. Notifications and calls
- `Notification` rows for `round_rejected`, `ticket_ready` and `table_call` (for the assigned waiter), each with an `href` to the bill or table. They stay until dismissed (`dismissedAt`). A signal on `user:{id}` makes the recipient's inbox refetch.
- **Guest call:** `POST /api/public/tables/{qrCode}/call`, rate-limited per IP. An unknown code returns 404. An insert that hits `table_call_one_open` returns the same "A waiter is on the way" answer, which is the "Table already calling" scenario.
- **Routing:** with an assigned waiter, a notification for that waiter. Without one, no per-person row: the call shows in the shared calls list of every signed-in waiter, through the `floor` topic. "Waiters on shift" means signed in, as decided in architecture §14.
- **Attend:** a conditional update `open → attended` (the loser gets "This record was already handled"), which also dismisses the table-call notification, then the client opens the table.

### D8. Read models for the boards
- **Table board** (`service.tableBoard`): every live table by section with free or occupied, assigned waiter, open bill total and one status. The status is the most urgent of the bill's rounds and tickets in this order: Ready to serve, Sent back, Awaiting cashier, Preparing, Not sent, Seated. An open call shows as a separate badge.
- **Bill total on the board** is the sum of lines of approved and served rounds. The bill screen also shows "Not yet approved" for pending rounds, as the v2 prototype did. Discounts arrive with epic 4.
- **Approval queue:** pending rounds by `sentAt`, with bill label, owner, lines and subtotal.
- **Station queue:** tickets of one station that are queued, then "Ready for pickup", then served in the last two hours, using the `Kanban` component from `@waldo/ui`.
- **Open tabs:** owner, total and time open.
- All five are plain queries over the existing indexes (`Round(status, sentAt)`, `Ticket(station, status, approvedAt)`, `Bill(status, kind)`).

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

### D10. Screens
- `/floor` (waiter, 375 px): table board by section, open tabs, calls, inbox.
- `/floor/bills/[id]` (waiter and bartender): orderable menu from epic 2, the draft, rounds with their status, "Send to cashier", "Mark served" on ready tickets, rejection reasons with "Edit".
- `/cashier` (768 px): "Open the day" when no day is open, then the approval queue with approve and reject (reason chips, note for "Other").
- `/station/bar` and `/station/kitchen` (768 px): the queue with the late highlight and "Ready", the "Ready for pickup" list, "Serve" for the bartender's own tabs, and the sold-out list from epic 2.

## Risks / Trade-offs

- **[The cashier gate slows service at peak]** → It is a product decision (v0, kept by the client). The queue is one tap per round, and signals reach the cashier within 3 seconds. Reporting can show time from send to approval later.
- **[A trigger on `Ticket` hides a rule from Prisma readers]** → It is named, commented in the migration, and covered by a DB test. Its error maps to a 500, since only a bug reaches it.
- **[Price changed between add and send]** → The waiter is stopped once with the new price. Better than the cashier approving a price the menu no longer has.
- **[Notification rows grow]** → Dismissed ones older than 7 days are deleted by the daily `cleanup` job (architecture §8.6).
- **[Calls from unassigned tables have no per-person record]** → The shared list shows them to every signed-in waiter, and attending closes the call for all. A shift roster (architecture §14) would allow targeted alerts later.

## Migration Plan

1. One migration made with `--create-only`: `round_one_draft_per_bill` and the `ticket_needs_approved_round` trigger. Everything else is in `init`.
2. `pnpm db:seed` opens a business day and adds a few open bills and tickets from the v2 prototype, so every board has data in development.
3. Rollback: deploy the previous build. The index and trigger only refuse states that the previous build never creates.

## Open Questions

- The two questions in `proposal.md` (ticket numbers per day, hold and chase).
- Should admin be able to act on any bill (send, mark served) as v0 allowed? This design keeps those to the bill's owner.
