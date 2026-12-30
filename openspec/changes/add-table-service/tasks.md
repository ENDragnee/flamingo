# Tasks

## 1. FEATURE-0301 · Schema, capabilities and contracts

- [x] 1.1 [backend] Check that `Bill`, `Round`, `RoundItem`, `Ticket`, `TicketCounter`, `TableCall` and `Notification` in `packages/db` match ARCH-009 §3.3, and that the `init` migration has `bill_one_open_per_table`, `bill_kind_shape`, `round_reject_note` and `table_call_one_open`; verify with DB tests that a second open bill on a table and a second open call on a table both fail
- [x] 1.2 [backend] Add the migration from design.md D4 and D5 (`round_one_draft_per_bill`, trigger `ticket_needs_approved_round`) and key `TicketCounter` and `Ticket` numbers by business day and station (DEC-0034); verify a second draft on a bill fails, a ticket insert for a pending round fails, and the counter gives 1, 2 per day and station and 1 again on the next day
- [x] 1.3 [backend] Add the permissions from design.md D1 with their role grants; verify with a unit test that a kitchen session has `service.ticket.advance` in scope `kitchen` only and a waiter has no `service.round.approve`
- [x] 1.4 [backend] Add `service.ts` and `day.ts` contracts and regenerate the client; verify `pnpm api:contract:check` passes

## 2. FEATURE-0302 · Business day and bills (table-service)

Depends on: FEATURE-0301.

- [x] 2.1 [backend] Add `settings.openDay` with the opening float; verify a second open day is refused and the float is stored in santim
- [x] 2.2 [backend] Add open table bill with the table rules from design.md D1 and the race handling from D3; verify the "Table assigned to another waiter", "Table already has a bill" and "First waiter in before the cashier" scenarios, and that two waiters opening one table at once get the same bill
- [x] 2.3 [backend] Add open tab (waiter, bartender) with a required guest name; verify the "Bartender opens a tab at the counter" scenario
- [x] 2.4 [backend] Add move tab to table (owner only, free table the owner may use); verify the "Guest moves from the bar to the lounge" scenario and that moving onto a table that just got a bill returns "That table already has a bill"
- [x] 2.5 [frontend] Add the cashier's "Open the day" form; verify at tablet width (768 px) that a second open day shows the refusal

## 3. FEATURE-0303 · Rounds (table-service)

Depends on: FEATURE-0302.

- [x] 3.1 [backend] Add add, change and remove draft lines (owner only), deleting the draft when its last line goes; verify the "Change quantities in a draft" and "Empty draft" scenarios
- [x] 3.2 [backend] Add send with the checks and the price refresh from design.md D4; verify the "Send a round" scenario, that a sold-out line is refused with its name, and that a changed price stops the send once and shows the old and new price
- [x] 3.3 [backend] Refuse any change to a pending, approved or served round; verify by calling the API directly on a pending round
- [x] 3.4 [backend] Add edit of a rejected round (back to draft), refused while another draft exists; verify the "Item unavailable" scenario and the "Send or clear the current round first" refusal

## 4. FEATURE-0304 · Cashier approval (cashier-approval)

Depends on: FEATURE-0303.

- [x] 4.1 [backend] Add the approval queue query and route; verify the "Two rounds waiting" scenario
- [x] 4.2 [backend] Add approve as in design.md D5 (conditional update, counter, one ticket per station, line links); verify the "Mixed round" and "Drinks only" scenarios and that two cashiers approving at once give one set of tickets and one "This round was already handled"
- [x] 4.3 [backend] Add reject with the four reasons, a required note for "Other", an audit entry and an owner notification; verify the "Reject with other" scenario and the audit entry
- [x] 4.4 [backend] Verify "Rounds never skip the cashier": a bartender's round on their own tab waits in the queue, and no API route creates a ticket for a round that is not approved
- [x] 4.5 [frontend] Add `/cashier` at tablet width (768 px) with approve and reject; verify the "Two rounds waiting" scenario with Playwright

## 5. FEATURE-0305 · Station tickets (station-tickets)

Depends on: FEATURE-0304.

- [x] 5.1 [backend] Add the station queue query and route; verify the "Bartender opens the bar queue" scenario
- [x] 5.2 [backend] Verify ticket numbering: the first mixed round of a business day gets B-1 and K-1, numbers count up per station with no gaps after a failed approval, and the next business day starts again at B-1 and K-1 (DEC-0034)
- [x] 5.3 [backend] Add mark ready (station role only) with the owner notification; verify the "Kitchen marks ready" scenario and that a bartender cannot mark a kitchen ticket ready
- [x] 5.4 [backend] Add counter serve for a bartender's own tab; verify the "Drink handed over at the counter" scenario and that it is refused on a waiter's bill
- [x] 5.5 [frontend] Add the late highlight from design.md D6 using `VenueSettings.lateTicketMinutes`; verify the "Slow ticket" scenario with a fixed clock
- [x] 5.6 [frontend] Add `/station/bar` and `/station/kitchen` at tablet width with mark ready; verify the "Bartender opens the bar queue" scenario with Playwright

## 6. FEATURE-0306 · Serving and the floor (table-service)

Depends on: FEATURE-0305.

- [x] 6.1 [backend] Add mark served (owner only) and the round's move to served when its last ticket is served; verify the "Round with drinks and food" scenario
- [x] 6.2 [backend] Add the table board query with the status order from design.md D8; verify the "Ready and preparing at one table" scenario
- [x] 6.3 [backend] Add the open tabs query with owner, total and age; verify the "Long-running tab" scenario with a fixed clock
- [x] 6.4 [frontend] Add `/floor/bills/[id]` with the epic 2 menu, the draft, round statuses, rejection reasons and "Mark served"; verify the whole order flow with Playwright at phone width, from opening a table to serving both tickets
- [x] 6.5 [frontend] Add `/floor` at phone width (375 px) with the table board and open tabs; verify the "Ready and preparing at one table" scenario with Playwright
- [x] 6.6 [frontend] Add the open guest calls to `/floor` with "Attend", which opens the call's table; verify the "Waiter attends" scenario with Playwright and that a second waiter attending the same call is told another waiter was first
- [x] 6.7 [frontend] Add "Move to a table" to the signed-in person's own tabs, with a picker of the free tables they may use; verify the "Guest moves from the bar to the lounge" scenario with Playwright and that losing the table shows "That table already has a bill" and lets them pick another
- [x] 6.8 [frontend] Add the open tabs, "Open a tab" and "Move to a table" to `/station/bar` for whoever holds `service.bill.open-tab`; verify the "Bartender opens a tab at the counter" scenario with Playwright at tablet width (768 px)
- [x] 6.9 [backend] Put each round's tickets (id, station, label, status, `readyAt`, `servedAt`, bar first) on the bill and round views, read with the bill rather than one query per round, so `/floor/bills/[id]` can show "Mark served" on the ready ones (design.md D8 amendment); verify that a round has none before approval, one per station after it, and the "Round with drinks and food" scenario on the bill

## 7. FEATURE-0307 · Notifications and customer calls (table-service, customer-calls)

Depends on: FEATURE-0306.

- [x] 7.1 [backend] Add notifications for rejected rounds, ready tickets and calls on assigned tables, with list and dismiss routes; verify the "Ticket ready" scenario and that a notification stays until dismissed
- [x] 7.2 [backend] Add `POST /api/public/tables/{qrCode}/call` with the per-IP rate limit; verify the "Table already calling" scenario and that an unknown code returns 404
- [x] 7.3 [backend] Add call routing as in design.md D7; verify the "Unassigned table" scenario with two signed-in waiters
- [x] 7.4 [backend] Add attend (conditional update, dismisses the notification, opens the table); verify the "Waiter attends" scenario and that a second waiter attending the same call sees "This record was already handled"
- [x] 7.5 [frontend] Add the notification inbox with dismiss; verify that a notification stays after a reload until dismissed

## 8. FEATURE-0308 · Live updates

Depends on: FEATURE-0307.

- [x] 8.1 [backend] Publish the signals in design.md D9 after commit; verify with the in-memory realtime that each write publishes its signal once
- [x] 8.2 [backend] Accept `Idempotency-Key` on send, approve, reject, ready, served, counter serve, attend and the public call; verify a repeated send with the same key returns the first answer and creates nothing new
- [x] 8.3 [frontend] Refresh each board with `useLive`; verify with two browser contexts that an approval shows on the bar board, and a ready ticket on the waiter's phone, within 3 seconds

## 9. FEATURE-0309 · Seed data and finish

Depends on: FEATURE-0308.

- [x] 9.1 [backend] Extend `pnpm db:seed` with an open business day and the v2 prototype's open bills, tabs and tickets; verify every board shows data on a fresh database
- [x] 9.2 [backend] Add the dismissed-notification cleanup to the daily `cleanup` job; verify a notification dismissed 8 days ago is removed and an undismissed one stays
- [ ] 9.3 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-table-service` after review, so its specs move into `openspec/specs/`.
- Update the epic 3 status in `openspec/roadmap.md`.
