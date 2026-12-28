# Tasks

Built after EPIC-11, in its module layout (DEC-0044). FEATURE-0701 is the base. FEATURE-0702 to FEATURE-0706 and the seed (FEATURE-0710) then run as parallel backend lanes, each in its own files, so lanes meet only in one line each of the `index.ts` files:

| Lane | `packages/core/src/reporting/` | `packages/api/src/modules/reporting/routes/` | `apps/web/src/server/api/reporting/` | Reads outside `reporting` (read-only) | Edits outside `reporting` |
| --- | --- | --- | --- | --- | --- |
| 0702 dashboard | `services/dashboard.ts`, `repositories/dashboard.ts` | `dashboard.ts` | `dashboard.ts` | `BusinessDay`, `Bill`, `DiningTable`, `Round`, `Ticket`, `TableCall`, `Payment`, `Adjustment`, `FolioLine`, `Room`, `Booking`, `Reservation`, `VenueSettings`; `inn`'s and `lounge`'s day rules (design.md D1) | none |
| 0703 revenue | `services/revenue.ts`, `repositories/revenue.ts` | `revenue.ts` | `revenue.ts` | `BusinessDay`, `Bill`, `Round`, `RoundItem`, `Adjustment`, `BillPart`, `Payment`, `FolioLine`, `DiningTable`, `Section`, `User`, `DayMethodTotal` (in a test) | none |
| 0704 tips | `services/tips.ts`, `repositories/tips.ts` | `tips.ts` | `tips.ts` | `BusinessDay`, `Bill`, `BillPart`, `Payment`, `FolioLine`, `User` | none |
| 0705 exceptions | `services/exceptions.ts`, `repositories/exceptions.ts` | `exceptions.ts` | `exceptions.ts` | `Adjustment`, `Bill`, `Round`, `RoundItem`, `Payment`, `BusinessDay`, `FolioLine`, `Folio`, `Booking`, `Room`, `Guest`, `AuditEntry`, `User`; `service.billLabel`, `inn.folioLabel` | none |
| 0706 audit log | `services/audit-log.ts`, `repositories/audit-log.ts` | `audit.ts` | `audit-log.ts` | `AuditEntry`, `User` | none |
| 0710 seed | — | — | — | — | `apps/web/scripts/demo-history.ts` (new); `apps/web/scripts/demo-service.ts`: the `beforeDay` option (design.md D18); one line in `apps/web/scripts/seed-demo.mjs` |

The base leaves one `// FEATURE-07NN` comment line per lane in `packages/core/src/reporting/index.ts`, mounts every route file as an empty router, and has every wiring file export `undefined`. Each lane replaces its own line. The deps signatures in `packages/api/src/modules/reporting/deps.ts` and the contracts in `reporting.ts` are the base's; changing one is a shared edit for the coordinator. `openapi.json` and the generated client are regenerated after the lanes merge. Each lane's export route is in its own route file (design.md D14). The screens are their own groups (FEATURE-0707 to FEATURE-0709), so no backend lane waits for a screen.

## 1. FEATURE-0701 · Permissions, contracts and the module

- [x] 1.1 [backend] Add `reporting.dashboard.view` and `reporting.report.view` to `PERMISSIONS` with no grant to any system role (design.md D2); verify with a unit test that only admin holds them, that both are refused with `module-off` while the `reporting` flag is off, and that `staff.audit.view` is not
- [x] 1.2 [backend] Add the `reporting.ts` contracts of design.md D16, and `report.exported`, the entity type `report` and `AUDIT_ACTION_GROUPS` to `audit.ts` (design.md D13); regenerate the client; verify the contract tests and `pnpm api:contract:check` pass, that every `AUDIT_ACTIONS` entry is in exactly one group, and that the range query refuses a date that is not real
- [x] 1.3 [backend] Create the `reporting` module in `packages/core/src/reporting/` (served as `@waldo/core/reporting`), `packages/api/src/modules/reporting/` (last in `MODULES`) and `apps/web/src/server/api/reporting.ts` with the lane files and slots above, the domain of design.md D1 (`presetRange` and the range rules of D3, `allocate` of D5, the exception kinds of D11, the cursor codec of D12, `toCsv` of D14), `services/shared.ts` (the permission constants, `readReport` with its read-only snapshot and statement timeout, the CSV answer and the `report.exported` entry), and a `text/csv` response helper in `packages/api/src/http.ts`; verify the domain with unit tests (at 01:00 on 14 December with 13 December's day open "Today" is 13 December; This week starts on Monday; 367 days and a reversed range are refused; `allocate` always adds up to its amount and gives 133.34 and 66.66 for the "Santim left over" scenario; a cell starting with `=` is quoted as text; a foreign cursor is refused), and that `pnpm lint:depcruise` and `pnpm lint:layers` pass
- [x] 1.4 [backend] Add the shared repositories: `repositories/days.ts` (the dashboard's day and the business days of a range, design.md D3, D6) and `repositories/money.ts` (counted bill payments, room-night lines and money received, design.md D4, D9); verify with DB tests that an overpayment is not counted, a room charge reversed with no new room is not counted (amount or tip), a room charge moved to another folio is counted once, a reversed night is not counted, a payment at 01:00 belongs to the day that was open, and two days opened on one date both count on it
- [x] 1.5 [backend] Check the route rule of design.md D2 for the module: every route lists its permission in `middleware`; verify with an API test over the empty routers that a cashier gets 403 for `GET /reports/revenue?from=yesterday` and for `GET /audit?from=yesterday` (the "Bad query from someone not allowed" scenario), and that the routes answer `unavailable` while their group is `undefined`
- [ ] 1.6 [frontend] Declare `/admin/today` on `reporting.dashboard.view` and `/admin/reports` on `reporting.report.view` with placeholder pages and their `STAFF_SCREENS` entries, add v4's Oversight area with Overview first and put Reports under Money and the Activity log under Business setup (design.md D17); verify with a UI test that admin lands on `/admin/today`, that a cashier's navigation has neither, and that with `reporting` off both are hidden and `/admin/audit` stays (the "Reports switched off" scenario's screen half)

## 2. FEATURE-0702 · The dashboard (reporting)

Depends on: FEATURE-0701.

- [ ] 2.1 [backend] Add the dashboard's day and its money: revenue with bar, kitchen and rooms, tips, expected cash and money received (design.md D6, D4, D5, D9); verify the "New payment", "After midnight" and "Day closed" scenarios with a fixed clock, and that before any day exists every figure is 0
- [ ] 2.2 [backend] Add the floor counts: open bills and tabs, tables occupied of total, rounds awaiting the cashier, tickets waiting, late and ready per station, open calls, and Needs you (design.md D6); verify the "Round sent" scenario's server half and the "Needs you" scenario, and that a ticket turns late after `lateTicketMinutes`
- [ ] 2.3 [backend] Add the inn and lounge counts with `inn`'s and `lounge`'s day rules, `null` while their module is off for the actor (design.md D6); verify the "Inn switched off" scenario, and with a fixed clock that the arrivals and departures match the room board's chips and the reservations match the lounge's Today list
- [ ] 2.4 [backend] Add `GET /reports/dashboard` (design.md D6, D2); verify the "Cashier opens reports" scenario for the dashboard, and that the answer reads one snapshot (a payment committed during the read changes no part of it)

## 3. FEATURE-0703 · The revenue report and money received (reporting)

Depends on: FEATURE-0701.

- [ ] 3.1 [backend] Add food-and-drink revenue with the station allocation in SQL (design.md D4, D5); verify the "Station split", "Station split with a bill discount", "Santim left over", "Tip is not revenue", "Voided bill" and "Overpayment" scenarios, and that the SQL allocation equals `allocate` on 200 generated bills
- [ ] 3.2 [backend] Add by owner, by section with "Tabs", by day, the previous period and the best sellers (design.md D5, D8); verify the "Section and owner" and "Tab with no table" scenarios, that `byDay` has every date of the range, and the previous period's dates
- [ ] 3.3 [backend] Add room-night revenue, nights and average rate (design.md D4, D8); verify the "Room nights", "Room night dates", "Reversed night", "Room charge then folio payment", "Room charge reversed" and "Room charge moved" scenarios
- [ ] 3.4 [backend] Add money received by method with charged to rooms and overpayments apart (design.md D9); verify the "Money received by method" scenario, and that for a closed day received plus its `room` payments equals its `DayMethodTotal` rows
- [ ] 3.5 [backend] Add `GET /reports/revenue` and `GET /reports/revenue/export` (design.md D8, D14); verify the "Payment after midnight", "Range too long", "Dates the wrong way round", "Open day in the range", "Export revenue" and "Export is recorded" scenarios, and the CSV's header and decimal format

## 4. FEATURE-0704 · The tips report (reporting)

Depends on: FEATURE-0701.

- [ ] 4.1 [backend] Add the tips per owner with the cash part and the paid bills (design.md D10); verify the "Waiter tips" and "Tip on a room charge" scenarios, that an overpayment's tip and a written-off room charge's tip are left out, and the order
- [ ] 4.2 [backend] Add `GET /reports/tips` and `GET /reports/tips/export` (design.md D10, D14); verify the export's rows match the report and it writes `report.exported`

## 5. FEATURE-0705 · The exceptions report (reporting)

Depends on: FEATURE-0701.

- [x] 5.1 [backend] Add discounts, comps and voids (design.md D11); verify the "Discounts this week", "Void" and "Left without ordering" scenarios, that `approvedBy` is set only for an adjustment that waited, and that adjustments on open bills are left out
- [x] 5.2 [backend] Add rejected rounds from `round.rejected`, manual payments, overpayments, cash differences and folio reversals (design.md D11); verify the "Rejected round", "Manual payments to review", "Cash difference" and "Folio reversal" scenarios, a typed card with a reason, and the folio's label
- [x] 5.3 [backend] Add the `kinds` and `staffId` filters, the totals per kind and the paging of design.md D12; verify the "Long list" scenario (120 exceptions, three pages, none twice, none missed when several share one `at`), that totals ignore paging, and that a foreign cursor is 422 on `cursor`
- [x] 5.4 [backend] Add `GET /reports/exceptions` and `GET /reports/exceptions/export` with the 10,000-row limit (design.md D14); verify the "Text that looks like a formula" scenario with a tab named `=HYPERLINK("x")`, and that 10,001 rows are refused

## 6. FEATURE-0706 · The audit log viewer (reporting)

Depends on: FEATURE-0701.

- [ ] 6.1 [backend] Add the audit list with the filters of design.md D13 and the paging of D12; verify the "Filter by staff member", "Money changes" and "History of one record" scenarios with fixed `at` values around midnight in the venue's time zone, an `outcome` of `failure` listing a refused request and a failed sign-in with its `actorLabel`, and the refusals of D16
- [ ] 6.2 [backend] Add `GET /audit/{id}` with `before`, `after`, `changes` and the request facts, and `GET /audit/actors` (design.md D13); verify that a redacted ID number stays redacted, a deactivated account is in the actors marked, and an unknown id is `not_found`
- [ ] 6.3 [backend] Add `GET /audit/export` (design.md D14); verify the "Too many rows" scenario and that the export writes `report.exported` with `entityId` `audit`
- [ ] 6.4 [backend] Add the routes under `staff.audit.view` and nothing that writes (design.md D13); verify the "Waiter opens the audit log" and "No editing" scenarios' server half (no `POST`, `PATCH`, `PUT` or `DELETE` under `/audit` in the OpenAPI document), and that the routes answer while `reporting` is off

## 7. FEATURE-0707 · The Overview screen (reporting)

Depends on: FEATURE-0702.

- [ ] 7.1 [frontend] Build `/admin/today` (design.md D17): the day, revenue with bar, kitchen and rooms, tips and expected cash, the bar, kitchen and inn cards, Needs you with its links, and the latest audit entries for a holder of `staff.audit.view`, live on the topics of design.md D7 at most once every 3 seconds and every 60 seconds; verify the "New payment" scenario with Playwright across two browsers (the payment in one, the dashboard in the other within 5 seconds), and the "Day closed" and "Inn switched off" scenarios at desktop and 768 px

## 8. FEATURE-0708 · The Reports screen (reporting)

Depends on: FEATURE-0703, FEATURE-0704, FEATURE-0705.

- [ ] 8.1 [frontend] Build `/admin/reports` (design.md D17): the presets and dates, the business chips, revenue with the period before, revenue per day, by section, by owner, received by method, best sellers and tips, with "Download CSV" on each; verify the "Station split", "Open day in the range" and "Range too long" scenarios with Playwright
- [ ] 8.2 [frontend] Add the exceptions part with its kind chips, staff filter, "Load more" paging and "Download CSV" (design.md D17); verify the "Discounts this week" and "Manual payments to review" scenarios with Playwright

## 9. FEATURE-0709 · The Activity log screen (reporting)

Depends on: FEATURE-0706.

- [ ] 9.1 [frontend] Replace the `/admin/audit` placeholder (design.md D17): the dates, staff member, group chips, outcome, the list with "Load more", an entry's details with its changes, and "Download CSV", with no edit or delete control; verify the "Filter by staff member", "Money changes" and "No editing" scenarios with Playwright

## 10. FEATURE-0710 · Demo history

Depends on: FEATURE-0701.

- [ ] 10.1 [backend] Add the `beforeDay` option to `seedDemoService` and the 28 closed history days of design.md D18 in `apps/web/scripts/demo-history.ts`, with their audit entries; verify on a fresh database that every CHECK and trigger holds, each history day is closed with its `DayMethodTotal` rows matching its payments, the demo day and the other seeds' rows are what they were without it (the demo day's bills, the lounge's reservations, the inn's rooms and folios), a second run changes nothing, a database that already had a day gets no history, and it refuses to run in production

## 11. FEATURE-0711 · Finish and full check

Depends on: FEATURE-0702, FEATURE-0703, FEATURE-0704, FEATURE-0705, FEATURE-0706, FEATURE-0707, FEATURE-0708, FEATURE-0709, FEATURE-0710.

- [ ] 11.1 [shared] Correct ARCH-009 §6 (counted payments and the room-charge write-off, room nights by night, allocation only by station, money received apart from revenue; design.md D4, D5, D9), ARCH-003 (the `reporting` module and what it reads), ARCH-004 §3 (the `/reports` and `/audit` routes), ARCH-005 §2 (the two permissions and the audit log's flag), ARCH-006 §3 and §7 (what the dashboard listens to; `report.exported` and the action groups) and ARCH-007 (the admin areas and `/admin/today`) for what this epic built, describe the demo history and the fresh database it needs in `docs/local-development.md`'s seed section (design.md D18), and update `STATUS.md`
- [ ] 11.2 [shared] Run the reports over a generated year at design.md D15's scale and record the times in the pull request; verify the revenue, tips and exceptions reports over the demo history add up with each other and with the closed days' `DayMethodTotal` rows
- [ ] 11.3 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm typecheck`, `pnpm test` (at concurrency 1, with Redis off and on) and `pnpm test:e2e` all green, and confirm every scenario in this change's spec has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-reporting` after review, so its spec moves into `openspec/specs/`.
- Update the epic 7 status in `openspec/roadmap.md`.
