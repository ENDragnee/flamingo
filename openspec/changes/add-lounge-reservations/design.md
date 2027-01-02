# Design

## Context

- Epic 2 gives sections and tables with seats, an assigned waiter and soft removal (EPIC-02/D7, D8); removing a table is already refused while it has a booked or seated reservation that has not ended (FEATURE-0206). Epic 3 gives table bills on an open business day (EPIC-03/D2, D3), the table board (EPIC-03/D8), the notification service (EPIC-03/D7) and idempotency keys (EPIC-03/D9, DEC-0038). Epic 4 closes a bill when its last part is paid and voids bills (EPIC-04/D4, D6). Signals go through the outbox (DEC-0039).
- The product rule is decided: no deposit and no minimum spend (DEC-0005). Screens follow the v4 prototype (DEC-0031), whose Reservations screen (`loungeV`, `rvM`, `rvseat` and `rvend` in `idea-board/v4/Inn-bar-restuarant.html`) differs from the spec in three ways DEC-0031 already settles for the spec: no deposit or minimum, an overlap cannot be saved anyway, and admin creates reservations too. Q-14 asks whether any of them should change; until a DEC says so, the spec stays.
- Q-04 (the default length used for overlap checks) is answered by the user with its proposed default, 2 hours (D4).
- The schema in `packages/db` (`lounge.prisma`) already holds `Reservation` with `ReservationStatus` (`booked`, `seated`, `completed`, `cancelled`, `no_show`), `overCapacityOk`, `billId` and `version`, and `VenueSettings.reservationDefaultMinutes` (120). The `init` migration has `reservation_times`, `reservation_party`, `reservation_place` and the exclusion constraint `reservation_no_overlap` over `tstzrange(startsAt, endsAt, '[)')` for booked and seated reservations with a table (ARCH-009 §3.5, §5). D15 lists what this epic adds.
- The `lounge` module is switchable behind the `lounge` flag (ARCH-003, ARCH-005 §2); the flag is declared in `@waldo/contracts` with default `true`.
- This epic is built after EPIC-11, and uses its module layout (DEC-0044).

## Goals / Non-Goals

**Goals:**
- The `lounge` module in `@waldo/core` with every use case of the spec, each checking its permission and row rules inside the use case (DEC-0017, DEC-0028).
- No two live reservations on one table overlap, enforced by the database and explained to staff with the clashing booking.
- Seating opens the table's bill through the `service` module, in the same transaction, and the reservation ends when that bill does.
- The Reservations screen for front desk, waiters and admin, and the next reservation on each table of the waiter's table board.

**Non-Goals:**
- Deposits and minimum spends (DEC-0005).
- Guests booking from the website: `add-public-site` turns a `BookingRequest` into a reservation through this epic's create use case.
- SMS or other messages to guests (Q-06 is about requests, not reservations).
- Reports over reservations (no-show rates, covers): `add-reporting`.
- Recurring reservations, waiting lists and floor-plan drag and drop.

## Decisions

### D1. The `lounge` module and its layout
- `lounge` owns `Reservation` (ARCH-003). It is laid out as DEC-0044 and EPIC-11 set: in `packages/core/src/lounge/`, `domain/` holds the pure rules, `services/` the use cases (no Prisma calls), `repositories/` every Prisma query on `Reservation`, and `index.ts` the public surface. Its routes, `deps.ts` and `index.ts` are in `packages/api/src/modules/lounge/`, and `apps/web/src/server/api/lounge.ts` wires it into the app.
- `domain/` holds: `reservationWindow(date, time, minutes, timezone)` (local date and time to `startsAt` and `endsAt`), `overlaps(a, b)` on `[start, end)`, `capacityWarning(partySize, seats)`, `canSeat(reservation, now)`, `canMarkNoShow(reservation, now)`, `isLate(reservation, now)`, `seatableTables(reservation, tables, now)` and the transitions of D2.
- `lounge` calls `service` (to open the bill, D8) and `venue` (to read sections and tables) through their `index.ts`. `billing` calls `lounge` (to end a reservation with its bill, D9). Neither `service` nor `venue` imports `lounge`, so there is no cycle.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 (PR #81):* the app's wiring is `apps/web/src/server/api/lounge.ts` plus one file per lane in `apps/web/src/server/api/lounge/` (`booking.ts`, `seating.ts`, `ending.ts`, `lists.ts`), and the API module's deps are grouped the same way, with the settings use cases under `booking`, so parallel lanes edit no shared file.

### D2. The `Reservation` model and its states
```text
booked ──seat──▶ seated ──bill paid or voided──▶ completed
  │
  ├──cancel──▶ cancelled           (any time before seating)
  └──no-show─▶ no_show             (once its start time has passed)
```
- A reservation is a guest name, a phone, a party size, a window `[startsAt, endsAt)`, a place (D3), an optional note, `overCapacityOk` (D6) and its creator. It holds a space for a time and nothing else: no deposit, no minimum spend (DEC-0005).
- `booked` is the only state that can be changed (D7), seated, cancelled or marked no-show. `seated` ends only with its bill (D9). `completed`, `cancelled` and `no_show` are final.
- Every transition is a conditional update on `status` and `version` (DEC-0020), so two staff acting on one reservation give one change and one `record_changed`.
- `seatedAt`, `seatedById` and `endedAt` record when it moved (D15); who cancelled or marked a no-show is in the audit entry (D14).

### D3. Booking a section or a table
- A reservation names exactly one place when it is booked: a live table (`tableId`), or a live section (`sectionId`) for "any table in the Lounge". A table booking does not store the table's section: its section is the table's current one, so moving the table (EPIC-02) moves the booking with it.
- A section booking is given a table when it is seated (D8). Until then it holds no table, so it is not part of the overlap rule (D5); the section-full warning (D6) covers it instead.
- **Times:** staff pick a local date, a start time (`HH:MM`) and a length in minutes; `reservationWindow` turns them into `startsAt` and `endsAt` in `VenueSettings.timezone`, so a 21:00 booking for 3 hours ends at 00:00 the next day. The length is 30 to 720 minutes in steps of 15; with none given it is the default of D4.
- **Validation** (`validation` with the field): a blank guest name, a phone that is neither an Ethiopian mobile number (`guestPhoneSchema` in `charges.ts`) nor an international one (`+` and 8 to 15 digits), a party of 0 or over 100, a start more than 30 minutes ago, a length outside the range, both or neither of table and section, and a table or section that is removed or unknown.
- The table or section row is read `FOR SHARE` in the booking's transaction, as `lockLiveSection` does when a table is added to a section (EPIC-02/D8), so it cannot be removed while the booking is saved. Removing a section is refused while it has a booked section reservation that has not ended, as removing a table already is (D15).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2027-01-02, FEATURE-0502 (2.9), the user's decision of 2027-01-01:* `GET /reservations/places` (`lounge.reservation.book`) answers the live sections in floor order, each with its live tables (`id`, `label`, `seats`), because front desk may read neither `GET /floor`, which shows bills, nor `/venue/*`. `lounge` owns the route and checks the permission; the rows come from `venue.sectionsWithTables`. It has no signal of its own: the form reads it when it opens, and a place removed meanwhile is refused on save.

### D4. Default length: 2 hours (Q-04)
- The default length is `VenueSettings.reservationDefaultMinutes`, 120 minutes, the answer to Q-04 that the user accepted. The booking form starts with it, and a booking that names no length gets it. Every reservation stores its own `endsAt`, so the overlap rule (D5) compares the stored windows and a later change of the default does not move existing bookings.
- Admin changes it with `PATCH /api/v1/lounge/settings { reservationDefaultMinutes }` (`lounge.settings.manage`, D12): 30 to 720 minutes in steps of 15, version-checked on `VenueSettings` (DEC-0020) and audited as `settings.lounge-changed`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0502 (PR #86):* `GET /lounge/settings` returns the default length to holders of `lounge.reservation.book` or `lounge.settings.manage`, because the booking form needs it; `PATCH` still needs `lounge.settings.manage`.

### D5. The overlap rule
- Two reservations on one table overlap when both are `booked` or `seated` and their windows meet: `a.startsAt < b.endsAt AND b.startsAt < a.endsAt`. Windows are half-open, so 19:00–21:00 and 21:00–23:00 do not clash (spec "Overlap check").
- **Checked twice.** The use case first looks for a clash on the table (the `(tableId, startsAt)` index) and refuses with `conflict`, `details.reason = "overlap"` and the clashing booking (`{ id, guestName, startsAt, endsAt }`), which the screen shows as "V1 is booked for Saba from 21:00 to 00:00. Choose another table or time." Then `reservation_no_overlap` backs it: two bookings saved at the same moment get one row and one exclusion violation (SQLSTATE `23P01`), which the repository maps to the same `overlap` answer after reading the winner.
- The rule holds for every write that gives a live reservation a table or a window: booking, changing (D7) and seating (D8). Cancelled, no-show and completed reservations free their window at once.
- Section bookings do not take part until they are seated (D3).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-30, the user's request:* the table's row is locked `FOR NO KEY UPDATE`, not read `FOR SHARE` (D3), when a reservation is booked, changed to it or seated at it, and when a website request is confirmed on it (EPIC-08/D11). With the shared lock two bookings could both pass the first check and then wait on each other at `reservation_no_overlap`; Postgres ended one as a deadlock (Prisma `P2034`), which answered 500. Now they queue on the table and the later one finds the clash in the first check, with the same answer. The exclusion constraint and its `23P01` mapping stay behind it. Each transaction locks one table, after the reservation or the request it is about, so the queue adds no deadlock; a bill opened on the table does not wait for it. A section is still read `FOR SHARE`.

### D6. Capacity and section-full warnings
- **Capacity** (spec "Capacity check"): a table booking whose party is larger than the table's seats is refused with `conflict`, `details.reason = "over_capacity"` and the seat count, unless the request says `confirmOverCapacity: true`. The screen shows "L2 seats 4. Book it for 6 anyway?" and resends with the confirmation; the reservation stores `overCapacityOk = true`. The same check runs when a booking is changed (D7) and when a reservation is seated at a smaller table (D8).
- **Section full:** a section booking whose window meets as many live reservations in that section (table bookings on its tables and other section bookings) as the section has live tables is refused with `conflict`, `details.reason = "section_full"` and the count, unless the request says `confirmSectionFull: true`. It is a warning, not a rule, because guests at a section often share or leave early (Open Questions).
- Neither warning is a database rule: both are a choice staff make, recorded in the audit entry (D14).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0502 (PR #86):* a section with no live tables always gets the section-full warning (0 bookings is as many as its 0 tables).

### D7. Changing a booked reservation
- `PATCH /reservations/{id}` (`lounge.reservation.book`) changes the guest name, phone, party size, date, time, length, place and note of a `booked` reservation, with its `version` (DEC-0020). A changed place or window runs D5's overlap rule and D6's warnings again; a smaller party may clear `overCapacityOk`.
- A seated, completed, cancelled or no-show reservation is refused with `conflict`, `details.reason = "not_booked"`.
- Audited as `reservation.changed` with the fields before and after.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 and FEATURE-0502 (PRs #81, #86):* the change sends the whole booking (the length required) with `version`, as the v4 form does. A change does not ask again for a warning staff already confirmed: over capacity on the same table with a party no larger than before, section full for the same section and window; a party that now fits clears `overCapacityOk`. The "start more than 30 minutes ago" refusal applies only when the start moves, so a late guest's booking can still be edited.
- *2027-01-02, FEATURE-0502 (2.10), the user's decision of 2027-01-01:* the phone may be left out of a change, and the saved one then stays, because a waiter who may change a booking is never shown it (D11, D12). An empty phone is refused, and creating still requires one. Whoever holds `lounge.reservation.book` may replace the phone by sending a new one, a waiter included; their answer still hides it, and the audit entry keeps both (D14).

### D8. Seating
- `POST /reservations/{id}/seat { tableId, ownerId?, confirmOverCapacity? }` (`lounge.reservation.seat`) seats a `booked` reservation, from the Reservations screen or from the table on the board.
- **When:** from 2 hours before `startsAt` until `endsAt` (`canSeat`). Earlier or later is refused with `conflict`, `details.reason = "not_seatable_now"`: a guest who comes after the window ends is a walk-in or a new booking.
- **Which table:** a table booking is seated at its own table, or at another free table when staff choose one, as v4 does when the booked table is still occupied. A section booking must be seated at a free table in its section (spec "Seat a section booking"); another section is refused with `validation` on `tableId`. A table is free when it is live, has no open bill and no other live reservation whose window meets this one's. `GET /reservations/{id}/tables` lists the choices, free tables of the right section first (`seatableTables`).
- **Who owns the bill:** the table's assigned waiter; else `ownerId`, which must be an active waiter (DEC-0035); else the actor, when the actor holds `service.bill.open`. Otherwise it is refused with `validation` on `ownerId` and the screen asks "Who is serving this table?" with the waiters on shift. A waiter may seat at any table, as front desk may: seating gives the bill to the table's waiter, so it does not take another waiter's table (EPIC-03/D1).
- **In one transaction:** lock the reservation, run D5's overlap rule on the chosen table, then call `service.openBillForSeating(ctx, tx, { tableId, ownerId })`, a new tx-scoped function in the `service` module's `index.ts` beside `closeBill`. It needs the open business day (`day_not_open`, EPIC-03/D2, amended) and refuses with `conflict`, `details.reason = "table_has_bill"` when the table already has an open bill (`bill_one_open_per_table`). Then a conditional update `booked → seated` sets `tableId`, `billId`, `seatedAt` and `seatedById`. If any step refuses, nothing is written.
- When the owner is not the actor, the owner gets a `reservation_seated` notification: "V1: Saba, party of 6, is seated" (v4's `rvseatgo`).
- The answer is the reservation with its bill's id, so a waiter who seated it goes straight to `/floor/bills/[id]`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 and FEATURE-0503 (PRs #81, #84):* seating before the start holds the table over `[min(now, startsAt), endsAt)`: the seatable list and the overlap check use that window, so a table booked by someone else until 21:00 is not offered at 20:30. The stored window does not move, so `reservation_no_overlap` still checks `[startsAt, endsAt)`. A named `ownerId` must be an active waiter; a live session (DEC-0035's "on shift") is not checked. "Who is serving this table?" is asked before `table_has_bill`. `GET /reservations/{id}/tables` needs `lounge.reservation.seat` and answers `not_booked` for a reservation that is not booked. Seating sets `overCapacityOk` to whether the party is over the seated table's seats; at the booked table an earlier confirmation still counts.
- *2027-01-02, FEATURE-0503 (3.7), the user's decision of 2027-01-01:* `GET /reservations/waiters` (`lounge.reservation.seat`) answers "Who is serving this table?" for staff who may not read `GET /staff`: every active waiter's `id` and `name`, by name. It is the same rule as `ownerId` (`staff.activeWaiters` beside `lockActiveWaiter`), so, as there, a live session is not checked. It has no signal of its own.

### D9. Completed with the bill, and "Left without ordering"
- **With the bill** (spec "Reservation end states"): a seated reservation becomes `completed`, with `endedAt`, when its bill closes. `billing` calls `lounge.endWithBill(ctx, tx, billId)` from `index.ts` inside the transaction that pays the last part (EPIC-04/D4), the one that settles a charge (EPIC-04/D8) and the one that voids the bill (EPIC-04/D6). It is a no-op for a bill with no reservation, and runs whatever the `lounge` flag says, because the rows exist. It is not audited, as closing a bill is not.
- **Left without ordering** (v4's `rvdone`): `POST /reservations/{id}/left` (`lounge.reservation.seat`) ends a seated reservation whose bill has no round other than an empty draft. It calls `service.closeEmptyBill(ctx, tx, billId)`, a new tx-scoped function that deletes the empty draft and moves the bill `open → voided` with `voidReason = "Left without ordering"`, `voidedById` and `closedAt`, refusing with `conflict`, `details.reason = "bill_has_rounds"` when a round was sent. The reservation becomes `completed` through `endWithBill`. Audited as `reservation.left`, not `bill.voided`, because no money or order is given away. Without it, an empty bill would keep the day from closing (DEC-0008) until admin voided it.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0504 (PR #85):* `billing` calls `endWithBill` from `payPart`, which both paying the last part and settling a charge go through, and from `voidBill`. A draft round with a line on it also refuses "Left without ordering" with `bill_has_rounds`. "Left without ordering" on a reservation that is not seated is a 409 with no `details.reason`. It locks the bill before the reservation, in the same order as paying and voiding.

### D10. Cancel and no-show
- **Cancel** (`POST /reservations/{id}/cancel { note? }`, `lounge.reservation.book`): `booked → cancelled` with `endedAt`, at any time before seating. The note is kept in the audit entry.
- **No-show** (`POST /reservations/{id}/no-show`, `lounge.reservation.book`): `booked → no_show` with `endedAt`, allowed once `startsAt` has passed by `ctx.clock` (`canMarkNoShow`); earlier is refused with `conflict`, `details.reason = "not_started"`. Its window, and so its table, is free at once (spec "Guest does not come").
- **Late:** a booked reservation more than 30 minutes past `startsAt` shows "Over 30 min late" on the screen and the board (`isLate`, v4's `rvLate`). Nothing changes on its own: there is no job that marks no-shows (Open Questions). A booked reservation whose `endsAt` has passed stays in the Past list with "Not closed" until staff cancel it or mark it a no-show.
- Both audited (D14).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 (PR #81):* a no-show needs the start to have passed (`now > startsAt`); exactly at the start it is refused with `not_started`.

### D11. The Reservations list and the table board
- **Reservations** (`GET /reservations?view=today|upcoming|past&sectionId=`, `lounge.reservation.view`): v4's three views. Today is every reservation whose `startsAt` falls on today's local date, plus every seated one and every booked one whose window has not ended; Coming up is later dates; Past is earlier ones, newest first. Each row has the guest, the party, the time and length, the place (table and section, or "Any table in Lounge"), the status, the late flag and, for a seated one, its bill's id. The phone is in the answer only for an actor holding `lounge.reservation.contact` (D12), as v4 hides it from waiters.
- **The table board** (spec "Upcoming reservations on the table board"): `GET /reservations/upcoming` (`lounge.reservation.view`) answers, for each live table, its next `booked` reservation whose window has not ended and that starts within the next 3 hours (`UPCOMING_HOURS = 3` in `domain/`), late ones included, and for each section the count of its section bookings in that time. The board's screen reads it beside `service.tableBoard` and shows "Reserved 20:00" with the guest and party on the table, and "2 bookings at 19:00" on the section's header. `service.tableBoard` itself is unchanged and never reads `Reservation`, so `service` does not depend on `lounge`; with the flag off the screen does not ask (D12).
- Both are plain queries on `(startsAt)` and `(tableId, startsAt)` plus the partial index of D15.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0505 (PR #83):* Today holds every reservation starting today, every seated one, and every booked one from before today whose window has not ended (read literally, "every booked one whose window has not ended" would pull every future booking into Today). The section filter also filters the chip counts. Past has no limit or paging yet. The board lists tables and sections in the order of their first booking's start.

### D12. Permissions and the `lounge` flag
- Permissions in DEC-0028's `module.resource.action` form, granted to the system roles by the migration `lounge_permissions` (a test compares the rows with `SYSTEM_ROLES`); admin holds all of them through `*`:

| Permission | Roles | Allows |
| --- | --- | --- |
| `lounge.reservation.view` | waiter, front_desk | The Reservations screen (`/reservations`) and the board's reservations (D11) |
| `lounge.reservation.book` | waiter, front_desk | Book, change, cancel and mark no-show (D3, D7, D10) |
| `lounge.reservation.seat` | waiter, front_desk | Seat, and "Left without ordering" (D8, D9) |
| `lounge.reservation.contact` | front_desk | The guest's phone in lists (D11) |
| `lounge.settings.manage` | admin | The default length (D4) |

- Admin books, changes and seats like front desk, as the spec says; v4's "view only" for admin is not followed (DEC-0031). Admin's navigation lists Reservations under Oversight; front desk and waiters have it in their own.
- **The flag:** `lounge` is a switchable module (ARCH-005 §2). While it is off for an actor, every `lounge.*` permission is refused with `module-off`, `/reservations` is hidden, the board does not ask for reservations (the screen checks `can(actor, "lounge.reservation.view")`), and the `lounge` topic is not granted. Existing rows stay: `endWithBill` still completes a seated reservation (D9), and venue still refuses to remove a table or section with a live one.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 (PR #81):* `lounge.reservation.view` declares no screen until `/reservations` exists (FEATURE-0505, 5.5), so no navigation entry points at a missing page.

### D13. Live signals and idempotency
| Action | Signal and topics |
| --- | --- |
| Book, change, cancel, no-show, left without ordering | `reservation.changed` on `lounge`, `floor` |
| Seat | `reservation.changed` on `lounge`, `floor`; `bill.changed` on `floor`, `cashier` (from `service`); the notification on `user:{owner}` when the owner is not the actor |
| A seated reservation completed with its bill | `reservation.changed` on `lounge`, `floor`, added by `endWithBill` inside billing's transaction |

- `lounge` is a new realtime area (`REALTIME_AREAS`), granted by `lounge.reservation.view` (`REALTIME_AREA_ACCESS`), so front desk hears it without the `floor` topic. `reservation.changed` is `{ type, id }` (DEC-0039). Changing the default length sends no signal: the form reads it when it opens.
- Book, seat, cancel, no-show and left without ordering accept an `Idempotency-Key` (DEC-0038), so a retry over weak Wi-Fi does not book twice. Change is version-checked instead.

### D14. Audit
- Transactional entries (ARCH-006 §7), entity type `reservation`: `reservation.created` (with `overCapacityOk` and `sectionFullConfirmed`), `reservation.changed` (before and after), `reservation.seated` (table, owner, and the table booked when it differs), `reservation.cancelled` (with the note), `reservation.no-show`, `reservation.left`; and `settings.lounge-changed`.
- The phone is kept in the entries (front desk needs to see who was booked), and `diffAuditValues` shows its change. Completing with the bill is not audited (D9).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0503 (PR #84):* `reservation.seated` records before `{status, table}` and after `{status, table, tableId, billId, owner, ownerId, bookedTable?, overCapacityOk?}`.

### D15. Database rules
One migration, `lounge_reservations`, made with `--create-only`, adds what `init` lacks; `lounge_permissions` grants D12's permissions.

| Rule | Enforced by |
| --- | --- |
| When it was seated, and by whom | `Reservation.seatedAt`, `seatedById` (FK to `User`, `Restrict`) |
| When it ended | `Reservation.endedAt` |
| A seated or completed reservation has a table and a bill | CHECK `reservation_seated_shape`: `status IN ('seated', 'completed')` implies `tableId`, `billId`, `seatedAt` and `seatedById` are set |
| An ended reservation says when | CHECK `reservation_ended_at`: `endedAt` is set exactly when `status IN ('completed', 'cancelled', 'no_show')` |
| A window is 30 minutes to 12 hours | CHECK `reservation_length` on `endsAt - startsAt` |
| A guest name is not blank | CHECK `reservation_guest_name` |
| Lists and the board are cheap | partial index `reservation_live_by_start` on `(startsAt)` where `status IN ('booked', 'seated')`; index `(sectionId, startsAt)` for the section-full count |
| The default length is in range | CHECK `venue_settings_reservation_minutes` (30 to 720) |
| A new notification kind | `NotificationKind` gains `reservation_seated` |

- `reservation_no_overlap`, `reservation_times`, `reservation_party` and `reservation_place` stay as `init` made them; "exactly one place at booking" is the domain's (D3), because a seated section booking holds both.
- Venue's section removal (`removeSection`, FEATURE-0206) also refuses while a booked section reservation has not ended, with the same message as tables.
- Contracts in `@waldo/contracts`: `lounge.ts` (the reservation view with and without the phone, book, change, seat, cancel, the list views, the upcoming view, seatable tables, the settings), the `reservation.changed` signal, the `lounge` area, the `reservation_seated` notification and D14's audit vocabulary.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0501 and FEATURE-0502 (PRs #81, #86):* `reservation_length` also refuses `endsAt <= startsAt`, so on such a row Postgres may name it instead of `reservation_times`. `Reservation`'s relations to `User` are named `ReservationCreator` and `ReservationSeater` (Prisma names only). Venue's OpenAPI description of the section-removal refusal still says only "a section with tables".

### D16. Screens
v4's Reservations screen (`loungeV`), at `/reservations` for front desk and waiters (375 px and 768 px) and in admin's Oversight:

- The Today, Coming up and Past chips with counts; a waiter's Today starts filtered to their tables, unassigned tables and section bookings, as v4 does, with "All" beside it. Rows as D11, with Booked, Seated, Finished, Cancelled and No-show badges and "Over 30 min late".
- "New reservation" and "Change": v4's form (guest, phone, date, start time, hours, guests, "Any table in {section}" or a table, note), without its deposit and minimum fields (DEC-0005). The overlap, capacity and section-full answers show in the form with their confirm buttons; the overlap has none.
- "Seat": straight to the booked table when it is free, else the free-table picker (D8), and the waiter question when the table has none. "Close": Cancelled or No-show, as v4's `rvend`, without its deposit refund. "Left without ordering" on a seated row with an empty bill.
- On `/floor`, a table with a booking in the next 3 hours shows "Reserved 20:00", the guest and the party; tapping it offers "Seat {guest}" to a waiter.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2027-01-01, FEATURE-0506:* "Seat {guest}" is a button of its own on the table, from 2 hours before the start (D8), so that a tap on the rest of it still opens the bill. It is for whoever holds `lounge.reservation.seat` and has the Reservations screen, admin included, and also on a table in use or locked to another waiter, as D8 lets them seat there.

### D17. Demo seed
`pnpm db:seed` adds v4's three reservations, without deposits: Henok Tilahun, 8 guests, V1 tonight at 20:00 for 3 hours, "Birthday"; Rahel Abebe, 4 guests, any Lounge table tonight at 19:00 for 2 hours; Nardos Yilma, 6 guests, L3 in two days at 21:00 for 3 hours. Also one cancelled and one no-show from yesterday, so the Past view has rows. All are created by the demo front desk account (Ruth Assefa), on tables that have no demo bill (EPIC-03's seed uses L1, L2, L4, T2, T3 and V2). It matches rows on guest name and `startsAt` and adds only what is missing, so a second run changes nothing, and it refuses to run in production, as the other demo seeds do.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-27, FEATURE-0507 (PR #82):* EPIC-04's payments seed now also has bills on L3, L5, T1, V1 and B1, so no VIP table is free of a demo bill: Henok's birthday is a VIP section booking (seatable once a VIP bill closes), and Nardos is on L6, which also seats 6. The cancelled booking (Selam Haile, T4) and the no-show (Yared Mulugeta, L6) are named by the seed. The seed writes no audit entries, like the other demo seeds.

## Risks / Trade-offs

- **[Guests stay past their window]** → The next booking on that table may start while the bill is open. Seating it is refused with `table_has_bill`, and the picker offers another free table; the board shows "Reserved 23:00" on the occupied table beforehand, so staff see it coming.
- **[Section bookings are not held against tables]** → Too many can be taken for one section; the section-full warning (D6) shows it, and staff decide.
- **[`billing` now calls `lounge`]** → A required module calls a switchable one. The call is one update with no permission check and works with the flag off; the alternatives (a listener wired through `createCore()` at four call sites, or a database trigger that sends no signal) are heavier or quieter.
- **[No automatic no-show]** → A forgotten booking keeps its table's window until its end. The late flag and the Past list's "Not closed" make it visible; a window ends on its own at `endsAt`, so a table is never held longer than booked.
- **[A walk-in can take a table reserved in 30 minutes]** → Opening a bill (EPIC-03) does not look at reservations; the board's badge is the warning.
- **[The default length changes]** → Only new bookings get the new default (D4); a booking keeps the window it was made with.

## Migration Plan

1. `lounge_reservations` and `lounge_permissions`, made with `--create-only` (D15). Existing rows pass the new CHECKs: no reservation is seated or ended before this epic.
2. `pnpm db:seed` gains the demo reservations (D17).
3. Rollback: deploy the previous build. The new columns are nullable and the new rules refuse only states the previous build never creates.

## Open Questions

Each has a proposed default, which the design above uses until the user answers.

- **Whom the bill belongs to when front desk seats a table that has no waiter.** Proposed: front desk picks one of the waiters on shift in the seat dialog (D8). Alternative: refuse until admin assigns the table.
- **Whether waiters see the guest's phone.** Proposed: no, as v4 hides it; only front desk and admin (`lounge.reservation.contact`, D11). Waiters still type it when they book, because the spec requires it.
- **Whether a job marks no-shows on its own.** Proposed: no; staff mark them, and a booking past its end shows "Not closed" (D10).
- **How "Left without ordering" closes the empty bill.** Proposed: as a void with the reason "Left without ordering", audited as `reservation.left` (D9). Alternative: close it as paid with a total of 0.
- **Whether a section that looks full is a warning or a refusal.** Proposed: a warning staff confirm (D6).
- **The seating window and the late threshold.** Proposed: seat from 2 hours before the start until the end; late after 30 minutes; both fixed in `domain/`, not settings (D8, D10).
- **Whether opening a walk-in bill on a table reserved soon should warn.** Proposed: no, the board's badge is enough; a warning would change EPIC-03's open-bill use case.
