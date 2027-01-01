# Design

## Context

- This epic reads what the others write and writes nothing of its own but one audit entry per export (D14). The rows are EPIC-03's bills, rounds, tickets and calls (EPIC-03/D2 to D7), EPIC-04's parts, payments, adjustments, voids, gateway charges and the day close (EPIC-04/D3 to D10), EPIC-05's reservations (EPIC-05/D2, D11) and EPIC-06's rooms, bookings, folios and folio lines (EPIC-06/D3, D12, D16 to D19, D21). The money definitions are ARCH-009 §6; where this design is more exact or corrects them, it says so (D4, D5, D9) and FEATURE-0711 corrects the document.
- What exists: `reporting` is a switchable module behind the `reporting` flag, default `true` (ARCH-003, ARCH-005 §2; `MODULES` and `FEATURE_FLAGS`), with no permission yet. `staff.audit.view` exists in the `staff` module and opens `/admin/audit`, today a placeholder (FEATURE-0105 built the table and the writers, not the viewer). `AuditEntry` has indexes on `(at)`, `(actorId, at)`, `(action, at)`, `(entityType, entityId)` and `(category, at)`; `BusinessDay.businessDate` ("the calendar date the day opened on, used for report ranges") has an index; `Payment` has `(businessDayId, method)`; `DayMethodTotal` freezes each closed day's totals per method (EPIC-04/D7). The audit vocabulary is `AUDIT_ACTIONS` and `AUDIT_ENTITY_TYPES` in `@waldo/contracts` (ARCH-006 §7).
- Screens follow the v4 prototype (DEC-0031): admin's Overview (`homeV`), Reports (`reportsV`) and Activity log (`actlogV` with `act0V` and `auditV`). v4 also shows expenses, daily targets, staff on duty and team hours, which no epic plans (DEC-0031's optional screens); they are left out (Non-Goals).
- Built after EPIC-11, in its layout (DEC-0044). EPIC-05's and EPIC-06's lanes departed from their designs where the plan left a gap (their amendments): a permission checked after the body was read (EPIC-06/D19, second amendment), conflict and validation reasons left unnamed (EPIC-06/D8, D18), list order and cursors (EPIC-06/D21), "today" (EPIC-05/D11, EPIC-06/D3) and a seed's rows. This design settles each up front: every route's permission runs in middleware before its query is read (D2), every refusal is named (D16), paging is D12, dates are D3, and the seed is D18.

## Goals / Non-Goals

**Goals:**
- The `reporting` module in `@waldo/core`: read-only use cases for the dashboard, the revenue, tips and exceptions reports and the audit log viewer, each checking its permission inside the use case (DEC-0017, DEC-0028).
- One rule for what money counts and on which date, so the dashboard, the reports and their exports always agree, and bar plus kitchen always add up to food and drink.
- Fast enough over a year of one venue's data with plain queries on the indexes that exist.
- v4's Overview, Reports and Activity log screens, the first two live or exportable.

**Non-Goals:**
- Expenses, daily targets, staff on duty and team hours (v4's optional screens, DEC-0031).
- Occupancy over a range, revenue by room type and average rate by type: the rows do not keep which type a night was sold as after a move (EPIC-06/D15).
- Stock reports (EPIC-09), reports sent by email or on a schedule, PDF, and several venues.
- Editing or deleting audit entries, which the database refuses anyway (DEC-0018).
- A summary table per day (D15).

## Decisions

### D1. The `reporting` module and its layout
- `reporting` owns no model (ARCH-003). It is laid out as DEC-0044 sets: `packages/core/src/reporting/` with `domain/`, `services/`, `repositories/` and `index.ts`, served as `@waldo/core/reporting`; `packages/api/src/modules/reporting/` with `deps.ts`, `index.ts` and one route file per feature in `routes/`; and `apps/web/src/server/api/reporting.ts` with one wiring file per feature in `apps/web/src/server/api/reporting/`, so parallel lanes edit no shared file (as EPIC-06/D1). `reporting` goes last in `MODULES`, so the OpenAPI document keeps its order (ARCH-004 §3.1).
- **Reads across modules.** Its repositories query the other modules' tables read-only, as `service` reads `BillPart` (EPIC-04/D1, first amendment); they never write. It imports from other modules' `index.ts` only pure rules: `inn`'s `localDay`, `isArriving`, `isDueOut` and `isOverdue` (EPIC-06/D3, D21), `lounge`'s `localDay` and `listViewOf` (EPIC-05/D11), and `service`'s `billLabel`. No module imports `reporting`, so there is no cycle.
- `domain/` holds: the range rules and presets (D3), `allocate(amount, lines)` (D5), the exception kinds and their labels (D11), the cursor codec (D12), the audit action groups' lookup (D13) and `toCsv` (D14).
- **One snapshot per answer.** Every use case runs its queries in one `REPEATABLE READ READ ONLY` transaction with `SET LOCAL statement_timeout = '10s'` (`readReport(ctx, fn)` in `services/shared.ts`), so the parts of an answer add up even while payments arrive. A query cut off by the timeout (SQLSTATE `57014`) answers `unavailable` with "This report took too long. Choose a shorter range."

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0701 (PR #100):* a third shared repository, `repositories/snapshot.ts`, holds `SET TRANSACTION READ ONLY`, `SET LOCAL statement_timeout` and the `57014` check, since services run no SQL. Prisma's transaction timeout is set above the statement timeout, so the statement timeout is what cuts a slow read. `@waldo/core/reporting` also exports its read-only figures (`countedBillPayments`, `countedBillTotals`, `roomNightTotals`, `moneyReceived`, `dashboardDay`, `daysInRange`, `rangeIncludesOpenDay`), so tests and the lanes can cross-check against them.
- *2026-12-28, FEATURE-0702 (PR #106):* the dashboard repeats in SQL billing's condition for a payment waiting for review (`reviewedAt` null and `entry = 'manual'`, `isOverpayment`, or `entry = 'pos'` with a `manualReason`, EPIC-04/D10), because billing exports no pure rule for it. It also reads `timezone` and `checkOutTime` from `VenueSettings` directly, because inn's settings repository is private. The module flags are read from `ctx.actor.flags`.
- *2026-12-28, FEATURE-0705 (PR #105):* besides `billLabel`, the exceptions report imports `service`'s `REJECT_REASON_TEXT` (the cashier's text of a rejection reason) and `inn`'s `folioLabel`.
- *2026-12-28, FEATURE-0711 (PR #108):* the snapshot also sets `SET LOCAL jit = off`: report queries cost enough to be JIT-compiled, which takes about 0.7 s each over a year in psql.

### D2. Permissions, the `reporting` flag and the audit log
Permissions in DEC-0028's form. No system role but admin holds them (admin through `*`), so there is no grant and no migration; a test checks that no other system role holds them:

| Permission | Allows | Screen |
| --- | --- | --- |
| `reporting.dashboard.view` (new) | The dashboard (D6) | `/admin/today` |
| `reporting.report.view` (new) | The revenue, tips and exceptions reports and their exports (D8 to D11, D14) | `/admin/reports` |
| `staff.audit.view` (exists) | The audit log viewer and its export (D13, D14) | `/admin/audit` |

- Admin can give the two new permissions to a custom role in the role editor (ARCH-005 §2); the spec's "admin only" is about the system roles.
- **The flag:** while `reporting` is off for an actor, both `reporting.*` permissions are refused with `module-off` and their screens are hidden. The audit log is `staff`'s, a required module, so it stays (spec "Reports switched off"; Open Questions).
- **Checked before the query is read.** Every route lists `requirePermission` in its `middleware`, which runs before zod reads the query, so a cashier or a switched-off module gets 403 even for a bad query (spec "Bad query from someone not allowed"; the gap EPIC-06/D19's second amendment closed late). The use case checks the same permission again (DEC-0017).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0701 (PR #100):* the base declares every lane's routes, each with its permission in `middleware`, and a route answers 503 `unavailable` until its lane wires the use case. With empty routers the route test could not have covered the lanes' routes, since they would answer 404.

### D3. Dates: the business date, ranges and "today"
- **Every figure has one date**, a local date in `VenueSettings.timezone`, and nothing else is used:

| Figure | Its date |
| --- | --- |
| A bill's revenue, discounts, comps and void; a payment (bill or folio) and its tip; a cash difference | the `businessDate` of its business day (`Bill.businessDayId`, `Payment.businessDayId`). Bills close before their day (DEC-0008), so a bill's payments share its day; a payment at 01:00 belongs to the day that was open (spec "Payment after midnight") |
| A night's revenue | its `nightDate` (EPIC-06/D3); a reversed night is taken out on that same date (D4) |
| A rejected round | the `businessDate` of its bill's day |
| A folio reversal (as an exception) | the `businessDate` of its `businessDayId`, else the local date of `postedAt` |
| An audit entry | the local date of `at`: the audit log is about instants, not trading days (spec "Filter by staff member") |

- **A range** is `from` and `to`, local dates `YYYY-MM-DD`, both inclusive. `from` after `to` is refused with `validation` on `to`, "The end date is before the start date"; more than 366 days with `validation` on `to`, "Choose at most 366 days" (spec "Range too long", "Dates the wrong way round"). A future date is allowed and has nothing in it. Two business days that opened on one date both count on it.
- **The current business date** is the open day's `businessDate`, or the local calendar date when no day is open. The screens' presets are computed from it by `presetRange(preset, current)` in `domain/`: Today; Yesterday; Last 7 days (the current date and the 6 before); This week and Last week (Monday to Sunday); This month and Last month (calendar months). So at 01:00 on 14 December with 13 December's day still open, "Today" is 13 December.
- **The open day in a range:** its figures count as they stand, and the answer says `includesOpenDay: true`, which the screen shows as "Today's figures change until the day is closed" (spec "Open day in the range").

### D4. What money counts
One rule, used by the dashboard, every report and every export. `repositories/money.ts` (the base's) holds it as SQL fragments the lanes compose:

- **A counted bill payment** is a `Payment` on a bill part (`billPartId` set) of a `paid` bill, with `isOverpayment = false`, and, for method `room`, only while one of its `room_charge` folio lines is not reversed. A room charge moved to the right room (EPIC-06/D18) keeps one unreversed line on the other folio, so it still counts once (spec "Room charge moved"); one reversed with no new room is **written off**: neither its amount nor its tip counts, on its own date, and it is listed as an exception (D11; spec "Room charge reversed"). This corrects ARCH-009 §6, which counts every `room` payment.
- **Food-and-drink revenue** = Σ `amount` of counted bill payments. Room charges therefore count once, on the day they were charged, and the folio payment that later settles them is not revenue (spec "Room charge then folio payment"). Discounts and comps are already off `amount` (EPIC-04/D3); tips are `tip`, never `amount` (spec "Tip is not revenue"); a voided bill has no payment (EPIC-04/D6; spec "Voided bill"); an overpayment is left out (EPIC-04/D9; spec "Overpayment").
- **Room-night revenue** = Σ `amount` of folio `night` lines with no reversal, by `nightDate`. A reversed night counts on no date (spec "Reversed night"). The reversal lines themselves are not summed, so a correction made days later changes the night's own date, not the day it was made; reversals happen only on an open folio (EPIC-06/D18), so a past date changes only while the stay is in house.
- **Revenue** = food and drink + room nights.
- **Tips** = Σ `tip` of counted bill payments, credited to `Bill.ownerId` (EPIC-04/D4). Folio payments carry no tip (EPIC-06/D17).
- **Money received** is a different figure, for the drawer and the providers' statements (D9): every payment of the day, bills and folios alike, by method.

### D5. Allocation: station, section and owner
- **By owner** and **by section** take the whole counted amount of a bill: its `ownerId`, and the section of its table (`DiningTable.sectionId` as it is now, removed sections and tables included under their names). A bill that is still a tab, never moved to a table, goes under "Tabs" (spec "Tab with no table"). This is more exact than ARCH-009 §6, which allocated these to lines.
- **By station** shares a bill's counted amount among its lines, because one bill holds bar and kitchen lines and a bill discount falls on both. The lines are the `RoundItem`s of its `served` rounds (a paid bill has no other, EPIC-04/D2); each line's net is `unitPrice × quantity` less its applied item adjustment's stored `amount` (EPIC-04/D3, D5). `allocate(amount, lines)` gives each line `floor(amount × net / Σ net)` and hands the santim left over, one each, to the lines with the largest remainder, ties by line id. So the stations add up to the bill's amount exactly (spec "Station split", "Station split with a bill discount", "Santim left over").
- The SQL does the same with window functions; `domain/allocation.ts` is the reference, and a test compares the two on generated bills.
- **Best sellers** (v4's): the 10 items with the most units on counted bills in the range, each with its units and its allocated amount, grouped by `menuItemId` and named by the newest `itemName`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0703 (PR #104):* the SQL split groups by bill and business date. That is the same as by bill, since a day cannot close while a bill is open (EPIC-04/D7). A line's net is floored at 0. The best sellers are ordered by units, then amount, then name, then id; owners and sections by amount, then name. A tab moved to a table counts under that table's section.
- *2026-12-28, FEATURE-0702 (PR #106):* the dashboard runs `allocate` in TypeScript over the day's lines instead of the SQL. Its day has about 1,200 lines, and `allocate` is the reference.
- *2026-12-28, FEATURE-0711 (PR #108):* for speed (D15), the revenue report runs the split once for both `byDay` and the best sellers (`allocatedTotals`). It sums item adjustments once through `Adjustment(billId)` instead of once per line, and names each best seller by its newest line (the greatest `RoundItem.id`, read by its primary key) instead of a sorted `array_agg`.

### D6. The dashboard
`GET /reports/dashboard` (`reporting.dashboard.view`). Its **day** is the open business day, or, when none is open, the most recently closed one, marked closed with its close time until the next opens (spec "Day closed"); before any day exists it is `null`, and every figure is 0. Money is the day's; the floor counts are now; the inn and the lounge use their own "today":

| Figure | Rule |
| --- | --- |
| Revenue | D4 for the day: food and drink split into bar and kitchen (D5), plus room nights with `nightDate` = the day's `businessDate` (spec "New payment", "After midnight") |
| Tips, expected cash | D4's tips for the day; for an open day, the float plus its cash payments and their tips, on bills and folios (EPIC-04/D7) |
| Received | the day's payments by method (D9) |
| Open bills, open tabs | `Bill` `open`, `kind` `table` and `tab` |
| Tables occupied of total | live tables with an open bill, of live tables |
| Rounds awaiting the cashier | `Round` `pending` |
| Tickets in the bar and in the kitchen | per station: waiting (`queued`, `preparing`, `on_hold`), of which late (`approvedAt` older than `VenueSettings.lateTicketMinutes`, EPIC-03/D6), and `ready` |
| Open customer calls | `TableCall` `open` |
| Rooms occupied of total | live rooms with a `checked_in` booking, of live rooms; out of order apart |
| Arrivals, departures | `isArriving` and `isDueOut` for `localDay(now)` (EPIC-06/D3, D21, the chips' amendment); overdue apart |
| Lounge reservations | today's list by `lounge`'s rule (EPIC-05/D11 and its amendment): booked (of which late), seated, completed |
| Needs you | adjustments `pending_approval`; payments waiting for review (EPIC-04/D10) |

- The inn and lounge parts are `null` while that module's flag is off for the actor, and the screen leaves them out (spec "Inn switched off"). Their rows are still counted in revenue, since money is money.
- At 01:00 on 14 December with 13 December's day open, money is 13 December's, the inn's arrivals are 14 December's, and the night in progress is 13 December's, exactly as the room board shows them (EPIC-06/D3).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0702 (PR #106):* "before any day exists, every figure is 0" applies to the money only. `day` is `null` and the money is 0 with `received` zero-filled, while the floor, station, inn and lounge counts are read as they are, so `tablesTotal` and `roomsTotal` show the real totals.
- *2026-12-28, FEATURE-0702 (PR #106):* an open day's expected cash leaves out overpayments, as the close does. A ticket is late once its age since `approvedAt` is greater than `lateTicketMinutes`; equal is not late.
- *2026-12-28, FEATURE-0702 (PR #106):* rooms occupied counts distinct live rooms with a `checked_in` booking, not bookings. Arrivals is the room board's arrivals chip and departures its due-out chip. Overdue is a subset of departures.

### D7. Live updates
- The dashboard listens on `floor`, `cashier`, `bar`, `kitchen`, `lounge` and `frontdesk`, as far as `topicsFor(actor)` grants them (ARCH-006 §3). Every figure of D6 changes only through writes that already signal one of them: payments, closing and voiding (`bill.changed`), rounds (`round.changed`), tickets (`ticket.changed`), calls (`call.changed`), the day (`day.changed`), reservations (`reservation.changed`), and rooms, stays and nights (`room.changed`, `booking.changed`, `folio.changed`).
- **No new topic, signal or publisher**, so no other module changes. Any signal marks the dashboard's query stale; it refetches at most once every 3 seconds, the last signal always followed by a fetch, and also every 60 seconds (late tickets, the inn's night turning at the check-out time) and on reconnect (ARCH-007's `useLiveRefresh`). A custom role without those topics gets the 60-second refresh only (spec "New payment", "Round sent").
- The reports and the audit log are not live: they are read when opened or refreshed.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2027-01-01, FEATURE-0711:* the dashboard has no listener of its own. The staff frame's one listener (ARCH-007 §7) tells it of a signal on any topic `topicsFor(actor)` grants, so others, such as `staff` and `housekeeping`, have it read again too, at the same pace.

### D8. The revenue report
`GET /reports/revenue?from=&to=` (`reporting.report.view`) answers, for the range (D3, D4, D5):

- `revenue`; `foodAndDrink` with `bar` and `kitchen`, which add up to it; `rooms` with the room-night revenue, the nights sold and the average rate (revenue ÷ nights, rounded to the santim, 0 with no night) (spec "Station split", "Room nights").
- `byOwner` (each owner's name and role, newest name, deactivated accounts included), `bySection` (with "Tabs"), both sorted by amount, largest first (spec "Section and owner").
- `byDay`: every date of the range with its bar, kitchen and room nights, zero-filled, for v4's chart.
- `previous`: the same-length range just before, with its revenue, for v4's "Up 12% on the 7 days before".
- `bestSellers` (D5), `received` (D9) and `includesOpenDay` (D3).

### D9. Money received by method
- Per method, Σ `amount`, Σ `tip` and the count of the range's payments on bills **and** folios, method `room` left out; overpayments apart, with their count and total; and `chargedToRooms`, Σ `amount` of counted `room` payments (spec "Money received by method"). A room charge is not money received; the folio payment that settles it is, on its own day.
- This replaces ARCH-009 §6's "revenue by payment method", which mixed the two: revenue has no method once a room charge is settled by cash at check-out. FEATURE-0711 corrects the document.
- For a closed day, `received` plus the day's `room` payments equals its `DayMethodTotal` rows (which leave out overpayments, EPIC-04/D7); a test checks it.

### D10. The tips report
`GET /reports/tips?from=&to=` (`reporting.report.view`): every staff member who owned a paid bill in the range, with their role, their tips (D4), of which cash, and their paid bills, sorted by tips, largest first, then by name; owners with no tip show 0 (spec "Waiter tips"). A tip on a room charge counts like any other, and a written-off one does not (spec "Tip on a room charge").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0704 (PR #102):* paid bills counts bills with status `paid` on the range's days. So a bill whose room charge was written off still counts, with no tip. The export's columns are Staff member, Role, Tips (ETB), Cash tips (ETB) and Paid bills.

### D11. The exceptions report
`GET /reports/exceptions?from=&to=&kinds=&staffId=&cursor=` (`reporting.report.view`). One row per exception, each with its date (D3), its instant `at`, its kind, the staff member, the amount (none for a rejected round), the reason, the bill or folio label (`billLabel`, `folioLabel`) and the kind's own fields:

| Kind | Rows | `at` | Staff member | Amount | Own fields |
| --- | --- | --- | --- | --- | --- |
| `discount` | `Adjustment` `applied` of kind `discount_percent` or `discount_amount` on a `paid` bill | `decidedAt`, else `requestedAt` | `requestedById` | its stored `amount` | the line's item for a line discount; `approvedBy` (`decidedById`) when it waited for approval (spec "Discounts this week") |
| `comp` | `Adjustment` `applied` of kind `comp` on a `paid` bill | as above | `requestedById` | its stored `amount` | the item; `approvedBy` |
| `void` | `Bill` `voided` that kept a round (a sent one: drafts are deleted at void, EPIC-04/D6) | `closedAt` | `voidedById` | its approved and served lines, less its applied adjustments' stored amounts | the owner (spec "Void"). An empty bill closed by "Left without ordering" (EPIC-05/D9) has no round and is not listed (spec "Left without ordering") |
| `rejected_round` | `AuditEntry` `round.rejected` (a round sent again loses its rejection, EPIC-03/D4, so only the entry keeps it) | the entry's `at` | the entry's actor | none | the reason and note from `after`, the round number, the bill's owner (spec "Rejected round") |
| `manual_payment` | `Payment` with `entry = manual`, or `pos` with a `manualReason` (EPIC-04/D10, FEATURE-0411 amendment) | `at` | `takenById` | `amount` + `tip` | method, reference, reviewed (by and when) (spec "Manual payments to review") |
| `overpayment` | `Payment` with `isOverpayment` | `at` | `takenById` | `amount` + `tip` | method, reference, reviewed |
| `cash_difference` | closed `BusinessDay` with `cashDifference <> 0` | `closedAt` | `closedById` | `cashDifference`, signed (negative is short) | expected and counted cash, the note as the reason (spec "Cash difference") |
| `folio_reversal` | `FolioLine` `reversal` | `postedAt` | `postedById` | the reversed line's amount | the line reversed (night or room charge), and the room it moved to, if any (spec "Folio reversal") |

- `kinds` is a list of the kinds above (default all; an unknown one is `validation` on `kinds`); `staffId` keeps the rows whose staff member it is (spec "Discounts this week" filtered to discounts).
- The answer also has, for the whole range and filter, each kind's count and total, unpaged.
- Discounts and comps on open bills are left out until the bill is paid: they can still be removed (EPIC-04/D5). Waiting adjustments are the dashboard's (D6).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0705 (PR #105):* a rejected round whose round row was deleted is still listed (sent back to draft, then its bill voided, which deletes the draft). It is dated by the local date of the entry's `at`, and its label, owner and round number are `null`.
- *2026-12-28, FEATURE-0705 (PR #105):* `movedTo` is the room number. It is found as the first `room_charge` line of the same payment on another folio, posted at or after the reversal. A reversed room charge's amount is the reversed line's, which includes the tip.
- *2026-12-28, FEATURE-0705 (PR #105):* manual payments and overpayments are listed whatever the bill's status, and on folios too. Totals count a missing amount as 0, so rejected rounds total 0. Ties within a kind are by id as text (`COLLATE "C"`), which for rejected rounds, whose ids are audit entry numbers, is not numeric order but is the same on every page.

### D12. Paging and cursors
- The exceptions list and the audit log are paged, newest first, **50 a page**, with no other page size. The order is total: exceptions by `at` descending, then kind, then id descending; audit entries by `at` descending, then id descending.
- `nextCursor` is opaque (base64url of the last row's sort key) or `null` on the last page. A cursor that does not decode to this list's key is refused with `validation` on `cursor` (422), "This link to a page is no longer valid" (as EPIC-06/D21's amendment did). The cursor does not carry the filters: the screen sends the same filters with it and drops it when they change.
- Keyset paging, so a page is one indexed query whatever its depth: the audit log on `(at)`, `(actorId, at)` and `(action, at)` (ARCH-009 §3.1); exceptions as one `UNION ALL` of the kinds' queries with `LIMIT 51`.

### D13. The audit log viewer
`GET /audit` (`staff.audit.view`, in the `reporting` API module, tag `audit`):

- **Filters**, all optional and combined with AND: `from` and `to` (D3's calendar dates, default the current local date, at most 366 days); `actorId` (one account); `group` (one of `AUDIT_ACTION_GROUPS`, below) and `actions` (any of `AUDIT_ACTIONS`; an unknown one is `validation` on `actions`); `entityType` and `entityId` together, for one record's history (one without the other is `validation` on `entityId`; spec "History of one record"); `outcome` (`success` or `failure`, so refusals and failed sign-ins can be listed); `category` (`mutation`, `security`, `system`).
- **`AUDIT_ACTION_GROUPS`** in `@waldo/contracts` puts every action in exactly one group (a test checks it): `money` (`payment.*`, `adjustment.*`, `bill.voided`, `day.*`, `folio.*`, `settings.payments-changed`; v4's "Money changes", spec "Money changes"), `service` (`round.*`), `staff` (`staff.*`, `role.*`), `security` (`auth.*`, `feature-flag.changed`, `report.exported`), `menu` (`menu.*`, `venue.*`), `lounge` (`reservation.*`, `settings.lounge-changed`), `inn` (`room-type.*`, `room.*`, `booking.*`, `settings.inn-changed`) and `stock` (`stock.*`).
- **Each entry** in the list: `id` (the `BigInt` as a string), `at`, the actor (`{ id, name }`, or `null` with `actorLabel`, such as the email typed at a failed sign-in), `action`, `entityType`, `entityId`, `reason`, `category`, `outcome` and `severity`. `GET /audit/{id}` adds `before`, `after`, `changes` (`diffAuditValues`, ARCH-006 §7), `metadata`, `requestId`, `ipAddress` and `userAgent`. Values were redacted when written (`AUDIT_REDACTED_KEYS`), and nothing is redacted again or added.
- **The staff filter** lists every account from `User`, deactivated ones marked, through `GET /audit/actors` (`staff.audit.view`), so a role holding only `staff.audit.view` can filter without `staff.account.manage`.
- **Read only:** the module serves no write on `AuditEntry`, and the screen offers none (spec "No editing"); the trigger and grants refuse it anyway (DEC-0018). Reading the log is not audited; exporting it is (D14).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0701 and FEATURE-0706 (PRs #100, #103):* `outcome` takes `success`, `denied` or `failure`. Refusals (`auth.denied`) and failed sign-ins are stored with outcome `denied`, so `outcome=denied` lists them, not `failure`. `actions` is a comma-separated list. An `/audit/{id}` that is not digits is `validation` on `id`; one made of digits that names no entry, even past the `bigint` range, is `not_found`.
- *2026-12-28, FEATURE-0706 (PR #103):* a missing `from` or `to` defaults to the venue's current calendar date, not the business date, as D3 dates audit entries. Each missing end defaults on its own, so `?to=` alone set before today is refused on `to`. An entry's `changes` list fields in the order `jsonb` keeps its keys (shorter first).

### D14. Exports
- `GET /reports/revenue/export`, `/reports/tips/export`, `/reports/exceptions/export` (`reporting.report.view`) and `/audit/export` (`staff.audit.view`) take the same filters as their lists, without `cursor`, and answer `text/csv; charset=utf-8` with a byte-order mark (so Excel opens it as UTF-8) and `Content-Disposition: attachment; filename="flamingo-revenue-2026-12-01-to-2026-12-07.csv"` (v4's "Copy for Excel"; spec "Export revenue").
- Contents: revenue, one row per date of `byDay` with bar, kitchen, food and drink, room nights, revenue, tips, the received methods and charged to rooms; tips, one row per owner; exceptions and the audit log, one row per entry (the audit log without `before` and `after`, with `changes` as text). Money is ETB with a dot and two decimals and no thousands separator (`1234.50`); instants are ISO 8601 in the venue's time zone.
- **Formula injection:** a cell that begins with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'` (`toCsv` in `domain/`), so a tab named `=HYPERLINK(…)` is text in a spreadsheet (spec "Text that looks like a formula"). Amounts are written by the code, not escaped.
- **At most 10,000 rows**: more is refused with `validation` on `to`, "Over 10,000 rows: choose a shorter range or a filter" (spec "Too many rows").
- **Audited:** each export writes `report.exported` (entity type `report`, `entityId` the report's key `revenue`, `tips`, `exceptions` or `audit`; `after` the filters and the row count; category `security`) through `ctx.audit.record` at once, not buffered; if it cannot be written the export fails (spec "Export is recorded").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0701 (PR #100):* `report.exported` is written through `ctx.audit.inTransaction` in a transaction of its own, after the read-only snapshot, because the snapshot cannot write and `Ctx` exposes no `record`. The effect is as above: written at once, and the export fails if it cannot be written.
- *2026-12-28, FEATURE-0703 to FEATURE-0706 (PRs #102 to #105):* the columns. Revenue: Date, Bar, Kitchen, Food and drink, Room nights, Revenue, Tips, Cash, Card, Telebirr, CBE Birr, M-Pesa, Charged to rooms, with no totals row and no overpayments column. Tips: as D10's amendment. Exceptions: Date, Time, Kind, Staff member, Amount (ETB), Reason, Bill or folio, Item, Approved by, Owner, Round, Note, Method, Reference, Reviewed by, Reviewed at, Expected cash (ETB), Counted cash (ETB), Line reversed, Moved to room. Audit log: Entry, At, Staff member, Staff id, Actor label, Action, Group, Record type, Record id, Reason, Category, Outcome, Severity, Changes (`path: before → after`, joined by `; `), Details (`metadata` as JSON), Request id, IP address, User agent. `after` holds the filters as filled in and `rows`.

### D15. Speed: plain queries, no summary table, no new index, no cache
- **Scale.** One venue: about 150 bills, 1,200 lines and 200 payments a day, 14 rooms, and a few thousand audit entries a day; a year is about 55,000 bills, 440,000 lines and 73,000 payments.
- **Plain queries** over the existing indexes: business days by `businessDate`, bills by `businessDayId`, rounds by `(billId, seq)`, lines by `roundId`, adjustments by `billId`, payments by `(businessDayId, method)` and `billPartId`, folio lines by folio, the audit log as D12. At this scale a year's revenue report is a few hundred milliseconds; the 366-day cap (D3) and the statement timeout (D1) bound the worst case. So the base adds **no migration**.
- **No summary table per closed day.** A closed day's payments never change (`business_day_closed_final`, `payment_on_open_day`), but its nights and room charges can still be reversed while the stay is in house (D4), so a summary would need correcting after the close. If a year's report ever passes 2 seconds on real data, add one for the bill side only (Open Questions).
- **No cache, in Redis or in Next.** Few people read these answers, and a cache would have to be cleared by every module's writes. No `CachedData` kind is added, nothing changes with `REDIS_ENABLED` (DEC-0037), and the Postgres path is the only path (ARCH-006 §4).
- FEATURE-0711 runs the reports over a generated year at the scale above and records the times in its pull request.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0711 (PR #108):* measured over a generated year at this scale (`reporting-year.test.ts`, run with `REPORTING_YEAR=1`; 365 days, 54,750 bills, 438,000 lines, 73,000 payments, 1.1 million audit entries), as medians of three: revenue 2.3 s, its export 1.7 s, tips 0.1 s, exceptions 0.07 s, their exports under 0.2 s, an audit log page 0.01 s and the dashboard 0.03 s. Before D5's FEATURE-0711 amendment, the revenue report ran the station split twice and hit the 10-second timeout. A year's revenue report is therefore about 2 seconds on generated data, not a few hundred milliseconds. The summary table stays an open question for real data (STATUS.md). The sums in `money.ts` are `bigint`, since a year passes `int4`'s 21.47 million ETB.

### D16. Contracts, validation and refusals
- `@waldo/contracts` gains `reporting.ts`: the range query (`from`, `to` as `YYYY-MM-DD`), the dashboard view, the revenue, tips and exceptions answers, the exceptions query (`kinds`, `staffId`, `cursor`), the exception kinds, the audit list query, entry, detail and actors, and the export queries; `audit.ts` gains `report.exported`, the entity type `report` and `AUDIT_ACTION_GROUPS`. There is no signal and no notification kind.
- Every refusal is named:

| Refusal | Answer |
| --- | --- |
| No permission, or the module switched off | 403, the guard's reason (`not-granted`, `module-off`) |
| A date that is not `YYYY-MM-DD` or not a real date | `validation` on `from` or `to` |
| `from` after `to` | `validation` on `to`, "The end date is before the start date" |
| More than 366 days | `validation` on `to`, "Choose at most 366 days" |
| An unknown exception kind or audit action, or a group not in `AUDIT_ACTION_GROUPS` | `validation` on `kinds`, `actions` or `group` |
| `entityType` without `entityId`, or the other way round | `validation` on `entityId` |
| `staffId` or `actorId` not a uuid | `validation` on that field; a uuid with no account lists nothing |
| A cursor this list did not give | `validation` on `cursor` (D12) |
| An export over 10,000 rows | `validation` on `to` (D14) |
| An audit entry id that does not exist | `not_found` |
| The statement timeout | `unavailable` (D1) |

### D17. Screens
v4's, without its expenses, targets, staff on duty and team hours (Non-Goals). Admin's sidebar gets v4's Oversight area, with Overview first, so admin lands on it (ARCH-007).

- **`/admin/today`**, Overview (v4's `homeV`; Oversight; desktop and 768 px): the day and whether it is open; revenue today with bar, kitchen and rooms (v4's three businesses: Bar, Restaurant for the kitchen, Inn), tips and expected cash; a card each for the bar, the kitchen and the inn with D6's figures; Needs you, linking to the approvals and the review list; and, for a holder of `staff.audit.view`, the latest 8 audit entries with "Open the activity log". Live (D7).
- **`/admin/reports`**, Reports (v4's `reportsV`; Money): the presets and dates (D3); v4's business chips (All, Inn, Restaurant, Bar), which filter the answer in the browser; revenue with the change on the period before; revenue per day; by section; by owner; tips; received by method; best sellers; and the exceptions with their kind chips and paging. "Download CSV" on each part (D14).
- **`/admin/audit`**, Activity log (v4's `actlogV`; Business setup): the date range, staff member, group chips (All, then each group, v4's "Money changes" among them), outcome, the list with paging, and an entry's details with its changes. No edit or delete control. "Download CSV".

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-30, FEATURE-0707:* no screen lists the adjustments that wait, and the dashboard answers only their count, so "Needs you" links each to its bill from the viewer's `discount_needs_approval` notifications. One whose notification was dismissed is counted with no link.

### D18. Demo history
`pnpm db:seed` adds **28 closed business days** before the demo day, so every preset up to Last month has something to show (FEATURE-0710, `apps/web/scripts/demo-history.ts`):

- **When:** only on a database that has never had a business day, as `seedDemoService` decides for its demo day (EPIC-03/D2, first amendment). `payment_on_open_day` refuses a payment on a closed day and `business_day_one_open` allows one open day, so history must be written before the demo day opens. `seedDemoService` gains one option, `beforeDay(tx, staff)`, which it calls inside its transaction just before it creates the demo day; `seed-demo.mjs` passes the history seed there. Nothing else of the other seeds changes. A database seeded before this epic gets no history; `docs/local-development.md` says to reset it first (Open Questions).
- **Each day,** by the demo cashier (Dawit Bekele), oldest first: open with a 2,000 ETB float; 8 to 20 bills on the demo tables and two tabs, owned by the demo waiters and the bartender, of the demo menu's items, every round approved with its tickets (numbered from B-1 and K-1 per day, DEC-0034) and served; paid by cash, card with a POS reference, Telebirr and CBE Birr through `simulated` charges (`txRef` `hist-{date}-{n}`, `providerRef` `SIM-HIST-{date}-{n}`), with tips on about half; then closed with its `DayMethodTotal` rows, its expected, counted cash and difference (two days short or over, with a note), as `closeDay` writes them. Counts and choices come from a generator seeded by the date, so they are the same on every machine.
- **Exceptions to show:** across the 28 days, discounts under and over the limit (the latter approved by the demo admin when one exists, else left out), comps, one void with a sent round, rejected rounds that were sent again, a manual CBE Birr payment and a typed card with a reason (both reviewed on older days, waiting on the last two), and one overpayment.
- **Audit entries** for those exceptions, as the use cases write them (`adjustment.*`, `bill.voided`, `round.rejected`, `payment.manual`, `payment.reviewed`, `day.opened`, `day.closed`), dated at their moments, so the audit log and the exceptions report have history. This differs from the other demo seeds, which write none, because these entries are what the audit log shows.
- **No collision with the other seeds:** history bills are paid and closed, so `bill_one_open_per_table` and the demo day's tables are untouched; ticket numbers are per history day; no notification, reservation, room, booking or folio is added (room nights come from the demo inn's in-house stays, EPIC-06/D27); references are prefixed `hist-` and `SIM-HIST-`, apart from `demo-payments`' `SIM-DEMO-`. It writes rows as the use cases would, so every CHECK and trigger holds, and refuses to run in production, as the other demo seeds do.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):
- *2026-12-28, FEATURE-0710 (PR #107):* `beforeDay(tx, staff, demoDay)` takes a third argument, the demo day about to open (`{ businessDate, openedAt }`), so the last history day closes before it. The history's counts are merged into `seedDemoService`'s result. "8 to 20 bills and two tabs" is 8 to 20 table bills plus two tabs a day.
- *2026-12-28, FEATURE-0710 (PR #107):* a comp above the limit waits for admin, as `applyAdjustment` decides, so one comp is approved that way. With no admin, the over-limit discounts and that comp are left out, and nothing is reviewed, so the older manual payments and the overpayment also stay on the review list. The void approves round 1, cancels its tickets and rejects the sent round 2 as `voidBill` does. The overpayment is a timed-out Telebirr charge whose late success comes four minutes after the cash payment, with no audit entry, as `settleCharge` writes it.

## Risks / Trade-offs

- **[A table moved to another section moves its past bills]** → Sections are read as they are now (D5). Snapshotting the section on the bill would need `service` to change; it is not worth it until tables move.
- **[A past date's room nights change after a reversal]** → By design (D4): the night was never earned. Reversals happen only on open folios, so only recent dates change; closed days' payments never do.
- **[Revenue and money received differ]** → They answer two questions (D4, D9). The report shows both, with charged to rooms beside received, so the difference is visible.
- **[A rejected round's reason lives only in the audit log]** → The exceptions report reads `round.rejected` entries (D11), so a round rejected before FEATURE-0304 wrote them would be missing; there is none outside tests.
- **[The dashboard refetches on every signal]** → At most once every 3 seconds per open dashboard (D7), and only admin opens it.
- **[Plain queries over a year]** → Bounded by the cap and the timeout (D1, D3, D15); the summary table is the way out if real data needs it.
- **[The history seed writes audit entries]** → They are marked by their seed-time actors and dates like any other; a database for real use is never seeded (the seed refuses production).

## Migration Plan

1. No migration: no table, column or index is added (D15), and the new permissions need no grant (D2).
2. `pnpm db:seed` gains the demo history on a fresh database (D18).
3. Rollback: deploy the previous build. Nothing is written but `report.exported` entries, which the previous build ignores.

## Open Questions

Each has a proposed default, which the design above uses until the user answers.

- **What a date range means.** Proposed: money by the business day's date (a payment after midnight counts on the day that was open), nights by their night, audit entries by the calendar (D3). Alternative: calendar dates for everything, splitting a night's trade at midnight.
- **Today on the dashboard after the day closes.** Proposed: the closed day stays on the dashboard, marked closed, until the next opens (D6). Alternative: zeros until a day opens.
- **A room charge reversed with no new room.** Proposed: written off, taken out of revenue and tips on the charge's date, and listed as an exception (D4, D11). Alternative: kept as revenue, with the write-off shown apart.
- **"Revenue by payment method".** Proposed: a separate "money received" by method, room charges beside it, overpayments apart (D9). Alternative: revenue by method with `room` as a method, as ARCH-009 §6 had.
- **The section of a bill.** Proposed: its table's section as it is now; tabs under "Tabs" (D5). Alternative: a section snapshot on the bill.
- **The audit log and the `reporting` flag.** Proposed: the audit log stays on `staff.audit.view` and is not switched off with reports (D2). Alternative: move it behind the flag.
- **Who sees reports.** Proposed: admin only among the system roles; admin may grant a custom role (D2).
- **The amount of a rejected round.** Proposed: none; nothing was given away (D11).
- **Which voids are exceptions.** Proposed: only bills that kept a sent round; "Left without ordering" is not listed (D11).
- **Speed.** Proposed: plain queries, a 366-day cap and a 10-second timeout, no summary table or cache (D15). Alternative: a summary row per closed day, written at close.
- **Exports.** Proposed: CSV of each report and the audit log, at most 10,000 rows, each export audited (D14). Alternative: none, or Excel files.
- **The week.** Proposed: Monday to Sunday (D3).
- **Demo history on an existing database.** Proposed: added only on a fresh one (D18); reset the database to see it.
- **Cash tips in the drawer** (EPIC-04's open question). Proposed: yes, as expected cash counts them (D6).
