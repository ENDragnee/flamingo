# Design

## Context

- EPIC-01 gives the front desk and housekeeping roles and the guard (ARCH-005). EPIC-03 gives bills and tabs on an open business day (EPIC-03/D2), the notification service (EPIC-03/D7) and idempotency keys (EPIC-03/D9, DEC-0038). EPIC-04 gives payments on bill parts through `payPart` (EPIC-04/D4), gateway charges with one idempotent `settleCharge` (EPIC-04/D8), late confirmations as overpayments (EPIC-04/D9), the manual fallback and its review list (EPIC-04/D10), and the database rules on `Payment` (EPIC-04/D13): `payment_one_target`, `payment_entry_method` (`room_charge` with method `room`), `payment_reference_rules` (a `room_charge` payment is on a bill part), `payment_immutable` and `payment_on_open_day`. Signals go through the outbox (DEC-0039).
- Product rules are decided: one nightly rate per room type (DEC-0007); online room requests are requests, not bookings (DEC-0006), so no deposit is modelled; no refunds through a provider (DEC-0042). Q-05 (check-in and check-out times) is open; this design uses its proposed answer, 14:00 and 11:00 (D3).
- Screens follow the v4 prototype (DEC-0031). Its front desk (`desk0V`, `bookingsV`, `bookM`, `folioHTML`), housekeeping (`roomstatV`) and admin rooms (`roomsV`) screens differ from the specs in ways the specs settle, as DEC-0031 does for the other epics: a deposit at booking, a rate typed per booking (DEC-0007), charges typed onto the folio at the desk (laundry, minibar, late check-out), discounts on a folio, stay-over cleaning requests and maintenance jobs. None is built (Non-Goals); Q-14 asks whether any should replace the specs.
- The schema in `packages/db` (`inn.prisma`) already holds `RoomType`, `Room` (`RoomStatus`), `RoomStatusLog`, `Guest`, `Booking` (`BookingStatus`), `RoomMove`, `Folio` (`FolioStatus`) and `FolioLine` (`FolioLineKind`), and `VenueSettings.checkInTime` (`"14:00"`) and `checkOutTime` (`"11:00"`). The `init` migration has `room_number_live`, `room_type_rate`, `room_ooo_note`, `booking_dates`, the exclusion constraint `booking_room_no_overlap` over `daterange(checkInDate, checkOutDate, '[)')` for booked and checked-in bookings with a room, `folio_line_shape`, the unique `(folioId, nightDate)`, and the append-only triggers on `FolioLine` and `RoomStatusLog` (ARCH-009 §3.6, §5). D25 lists what this epic adds.
- `inn` is a switchable module behind the `inn` flag, default `true` (ARCH-003, ARCH-005 §2). Three permissions exist with their screens and grants: `inn.room.view` (`/rooms`) and `inn.booking.manage` (`/bookings`) for front desk, `inn.room.clean` (`/housekeeping`) for housekeeping; the realtime areas `frontdesk` and `housekeeping` are granted by them (ARCH-006 §3). The audit vocabulary already has `folio.posted`, `folio.reversed` and the entity type `folio`.
- This epic is built after EPIC-11 and uses its module layout (DEC-0044). EPIC-05's lanes departed from its design in places its plan left unclear (EPIC-05/D4, D7, D8, D11, D15 amendments); this design settles the same kinds of question up front: what each list's "today" is (D3, D21), the settings read route (D6), what a change sends (D9), the order rows are locked in (D1), and a seed that adds no table bill or reservation (D27).

## Goals / Non-Goals

**Goals:**
- The `inn` module in `@waldo/core` with every use case of the four specs, each checking its permission and row rules inside the use case (DEC-0017, DEC-0028).
- No room sold twice for a night, by room (database) and by type (row lock and count), explained to staff with the clashing night or booking.
- Nights posted once each, at the rate of the moment, by check-in, by an hourly job and by check-out.
- Charge to room as a way to pay a bill part, and folio payments by every method a bill takes, through `billing` so that every `Payment` and `GatewayCharge` is written in one place.
- The room board, the booking screens and the folio for front desk, the housekeeping board, admin's rooms screen, and "Charge to room" in the payment sheet.

**Non-Goals:**
- Deposits before check-in, and rates typed per booking or per guest (DEC-0006, DEC-0007).
- Charges typed onto a folio at the desk (laundry, minibar, late check-out fee), folio discounts, and minibar stock (v4; Q-14).
- Refunds, and money owed back to a guest (DEC-0042; D17, D18).
- Guests booking from the website: `add-public-site` turns a `BookingRequest` into a booking through this epic's create use case (D8).
- Stay-over cleaning requests, maintenance jobs and inspection steps (v4).
- Reports over occupancy and room revenue: `add-reporting` reads the rows (ARCH-009 §6).

## Decisions

### D1. The `inn` module and its layout
- `inn` owns `RoomType`, `Room`, `RoomStatusLog`, `Guest`, `Booking`, `RoomMove`, `Folio` and `FolioLine` (ARCH-003). It is laid out as DEC-0044 sets: `packages/core/src/inn/` with `domain/` (pure rules), `services/` (use cases, no Prisma calls), `repositories/` (every Prisma query on its models) and `index.ts`; `packages/api/src/modules/inn/` with `deps.ts`, `index.ts` and one route file per feature in `routes/`; and `apps/web/src/server/api/inn.ts` with one wiring file per feature in `apps/web/src/server/api/inn/`, as EPIC-05/D1's amendment did, so parallel lanes edit no shared file. Its routes are under `/api/v1/inn/`, except charge to room (D19).
- `domain/` holds: `stayDates` and `nightsOf(checkIn, checkOut)`; `localDay(now, timezone, checkOutTime)` giving `today` and `currentNight` (D3); `canCheckIn`, `canMarkNoShow`, `isDueOut`, `isOverdue`; `dueNights(stay, posted, currentNight)` (D12); `freeByNight(capacity, occupancy)` and `firstFullNight` (D7); `folioBalance(lines)` and `canReverse(line, lines)` (D16, D18); `surnameMatches(typed, surname)` (D19); the booking and room transitions of D2; and `toBookingView`, `toRoomView`, `toFolioView`, which drop the phone and ID unless asked for them (D22).
- **Who calls whom.** `billing` calls `inn` through its `index.ts` for charge to room, folio payments and folio charges (D17, D19): `inn` exports tx-scoped functions (`lockStayInRoom`, `lockOpenFolio`, `postRoomCharge`, `postFolioPayment`, `folioLabel`). `inn` never imports `billing`, `service` or `lounge`; it calls `settings` (`openDayOf`, for a night line's business day) and `staff` (`notifier`). Check-out reads whether a `GatewayCharge` waits on the folio straight from the table, as `service` reads `BillPart` and `GatewayCharge` (EPIC-04/D1, first amendment), so there is no cycle.
- **Lock order**, for every use case that takes more than one row: room types by id, then bookings by id, then rooms by id, then folios by id. Billing takes the bill first and then `inn`'s rows in that order, as it does for `lounge` (EPIC-05/D9, amendment). A use case that needs a row of an earlier kind after a later one reads it without a lock.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89):* the `night-audit` job is defined in `apps/web/src/server/api/inn/night-audit.ts`, which `platform.ts` registers once it is defined, so FEATURE-0604 edits no file outside `inn`.
- *2026-12-28, FEATURE-0605 (PR #97) and FEATURE-0606 (PR #94):* `billing` imports from `inn`'s index `lockOpenFolio`, `lockFolioToSettle`, `postFolioPayment`, `folioLabel`, `folioViewOf`, `folioBalance`, `lockStayInRoom`, `postRoomCharge` and `surnameMatches`. Moving a room charge (D18) finds the other room's stay with its own `stayInRoom` in `repositories/folio.ts`, not `lockStayInRoom`; the two may be merged later. Billing declares its own `inn.folio.manage` constant, because `inn`'s `services/shared.ts` is not exported.
- *2026-12-28, FEATURE-0607 (PR #92):* the room-ready notice's recipients are read by `inn`'s own `activeHoldersOf`, a copy of billing's `holdersOf`, because `inn` does not import `billing`.

### D2. The `Booking` and `Room` states
```text
Booking:  booked ──check in──▶ checked_in ──check out (balance 0)──▶ checked_out
            ├──cancel──▶ cancelled        (any time before check-in)
            └──no-show─▶ no_show          (once its check-in date has passed)

Room:     ready ──check in / move in──▶ occupied ──check out / move out──▶ dirty
          dirty ──start──▶ cleaning ──finish──▶ ready
          ready, dirty, cleaning ──out of order (note)──▶ out_of_order ──fixed──▶ dirty
```
- `booked` can be changed (D9), checked in, cancelled or marked no-show. `checked_in` can change its departure (D14), move rooms (D15), correct its guest's details (D9) and check out (D13). `checked_out`, `cancelled` and `no_show` are final.
- Every transition is a conditional update on `status` and `version` (DEC-0020), so two staff acting on one booking or room give one change and one `record_changed`.
- Every room status change writes a `RoomStatusLog` row (from, to, note, actor) in the same transaction; it is the room's history (ARCH-009 §3.6), so room status changes are not audited (D24). The system never changes a room's status on its own (spec "After check-out", "After a move", "Room cleaned").

### D3. The inn's day: dates, times and "today" (Q-05)
- Stays are local dates in `VenueSettings.timezone`; nights are `[checkInDate, checkOutDate)`, so a 12 to 14 December booking is the nights of 12 and 13 December. The check-in time (14:00) and the check-out time (11:00) are `VenueSettings.checkInTime` and `checkOutTime` (D6; spec "Check-in and check-out times", "Default times").
- `localDay(now)` gives two dates, which every rule and list below uses and nothing else:
  - **`today`**: the local calendar date.
  - **`currentNight`**: the night in progress. It is `today` from the check-out time on, and the day before until then, so at 09:00 on 13 December it is 12 December and at 11:00 it is 13 December. A guest still in at the check-out time stays another night (spec "Check-in and check-out times").
- The rules:

| Rule | Holds when |
| --- | --- |
| A booking may start | `checkInDate >= currentNight` (so at 02:00 a walk-in can be booked for the night in progress) |
| Check in (D11) | `booked`, `today >= checkInDate` and `currentNight < checkOutDate` |
| Mark no-show (D10) | `booked` and `today > checkInDate` (spec "No-show on the arrival date") |
| A night N is due (D12) | `checkInDate <= N <= currentNight` and `N < checkOutDate`; the first night is also due at check-in when it has not begun |
| Due out | `checked_in` and `checkOutDate <= today` |
| Overdue | `checked_in` and `checkOutDate <= currentNight` (spec "Overdue departure") |

- The check-in time is shown, not enforced: a ready room can be checked in early, because the spec's only condition is a ready room.

### D4. Room types and rates
- `POST /inn/room-types` and `PATCH /inn/room-types/{id}` (`inn.room.manage`): a name (trimmed, 1 to 60 characters, unique without regard to case: `RoomType.name` is citext and unique, mapped to `validation` on `name`, spec "Duplicate type name"), the maximum guests (1 to 20), the nightly rate in santim (1 ETB to `MAX_PRICE_SANTIM`, spec "Rate not positive") and an optional description. Edits are version-checked (DEC-0020).
- **Rates** (DEC-0007): the rate is read when a night is posted (D12); a posted night keeps its amount, and nothing rewrites lines when the rate changes (spec "Rate rises mid-stay"). Lowering the maximum guests does not touch bookings already made.
- A room type is not removed in v1: `Booking` and `Room` point at it with `Restrict`. One with no live rooms has no capacity, so it cannot be booked (D7).
- Audited as `room-type.created` and `room-type.changed` (with the rate before and after).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89) and FEATURE-0602 (PR #90):* admin's screen also needs `GET /inn/room-types` and `GET /inn/rooms`. `room_number_shape` also refuses spaces around the number and more than 10 characters.

### D5. Rooms: add, change and remove
- `POST /inn/rooms` and `PATCH /inn/rooms/{id}` (`inn.room.manage`): a number (trimmed, 1 to 10 characters, unique among live rooms, `room_number_live`, mapped to `conflict` with `details.reason = "duplicate_number"`; spec "Duplicate room number"), a floor (0 to 99) and a room type. A new room starts `ready` (spec "Add a room").
- **Changing the type** is refused with `conflict`, `details.reason = "room_has_booking"` and the bookings (`{ id, guestName, checkInDate, checkOutDate }`) while the room has a `booked` or `checked_in` booking assigned whose `checkOutDate` is after `currentNight` (spec "Change the type of a booked room"). Otherwise both types' rows are locked (D1) and the old type's capacity is checked against its occupancy for every night from `currentNight` on (D7); a shortfall is refused with `conflict`, `details.reason = "type_full"` and the first night.
- **Removal** (`DELETE /inn/rooms/{id}`) sets `removedAt`, with the same two refusals (spec "Room with a future booking"). Past stays keep pointing at the room, and the number can be used again (spec "Remove a free room"). An occupied room always has a live booking, so it is never removed.
- Audited as `room.created`, `room.changed` and `room.removed`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0602 (PR #90):* a type change or removal is refused for every `checked_in` booking of the room, overdue ones included, and for `booked` ones whose stay runs past `currentNight`, so an occupied room is never removed. An out-of-order room is left out of the `type_full` check, as D7 already leaves it out of capacity. `DELETE /inn/rooms/{id}` takes `{ version }` in its body. A duplicate number answers `conflict` with `duplicate_number` and also names the `number` field. A type change locks both types, then the room (D1).

### D6. The inn settings
- `GET /inn/settings` answers `{ checkInTime, checkOutTime, timezone, version }` to holders of `inn.room.view`, `inn.booking.manage`, `inn.room.clean` or `inn.settings.manage`, because the board, the booking form and the housekeeping board show the times (the gap EPIC-05/D4's amendment closed late).
- `PATCH /inn/settings { checkInTime, checkOutTime, version }` (`inn.settings.manage`): `HH:MM` times, version-checked on `VenueSettings`, audited as `settings.inn-changed` (spec "Admin changes the times"). A new check-out time applies from the next night; nights already posted stay.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89):* `getSettings` answers a `Result`, because any of four permissions may read the times.

### D7. Availability
- **Capacity** of a room type: its live rooms that are not `out_of_order`. **Occupancy** of a type on night N: the `booked` and `checked_in` bookings covering N that hold a room of that type: assigned to a room of the type, or with no room and `roomTypeId` of the type. A booking's room decides its type once it has one, so a move that keeps the rate (D15) still counts in the room's type.
- **A booking by type** is accepted only when occupancy is below capacity for every night of the stay; otherwise `conflict`, `details.reason = "no_room_free"` and the nights that are full, which the screen shows as "Every Deluxe Double is booked on 13 Dec" (spec "Fully booked type").
- **A booking for a room** is accepted only when the room is live, not `out_of_order` (`conflict`, `details.reason = "room_out_of_order"` with the note; spec "Room out of order"), has no live booking on any night of the stay (`conflict`, `details.reason = "room_booked"` with the clashing booking's dates; spec "Room already booked"), and its type passes the count above. Nights are half-open, so 12 to 14 and 14 to 16 do not clash (spec "Back to back").
- **Checked twice.** Every write that adds occupancy (create, change, departure change, move) locks the room type row `FOR UPDATE` (`lockRow`, ARCH-006 §1) before counting, so two bookings for the last room are saved one after the other and the second is refused (spec "Two staff at once"; ARCH-009 §5). For a room, `booking_room_no_overlap` backs the pre-check: an exclusion violation (SQLSTATE `23P01`) is mapped to the same `room_booked` answer after reading the winner, as EPIC-05/D5 does.
- **Out of order lowers capacity without asking** (D20): it is never refused for bookings it leaves without a room. The board lists the nights a type is overbooked (D21), and check-in offers only rooms free for the whole stay (D11).
- `GET /inn/availability?from=&to=&roomTypeId=` (`inn.booking.manage`) answers, per type and night, the free count, and the rooms free for the whole range, for the booking form.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0603 (PR #91):* `GET /inn/availability` refuses a range over 60 nights (`validation` on `to`) and an unknown `roomTypeId` (`validation` on `roomTypeId`), and lists every room type, including one with no live rooms (capacity 0). `no_room_free` says "Every {type} is booked on 13 Dec" with `details.nights`.

### D8. Creating a booking
- `POST /inn/bookings` (`inn.booking.manage`) takes the guest's name and surname, a phone, the number of guests, the check-in and check-out dates, a room type or a room (exactly one), and an optional note (spec "Book by room type", "Book a specific room"). A room sets the booking's type to the room's type.
- **The guest** is a new `Guest` row with `fullName`, `surname` and `phone`. The surname is what charge to room checks (D19); the form fills it with the last word of the name and staff may change it. The ID is taken at check-in (D11). Guests are not looked up or merged across bookings in v1.
- **Validation** (`validation` with the field): a blank name or surname; a phone that is neither an Ethiopian mobile number nor an international one (`reservationPhoneSchema`, EPIC-05/D3); guests from 1 to the type's maximum (spec "Too many guests"); a check-out date not after the check-in date, a check-in date before `currentNight`, a check-in date over 365 days ahead, or more than 60 nights (spec "Dates the wrong way round"); both or neither of type and room; and a type or room that is unknown or removed.
- Then D7, under the room type's lock. Saved as `booked`, by `createdById`. Audited as `booking.created`; accepts an `Idempotency-Key` (D23).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0603 (PR #91):* "Over 365 days ahead" counts from `today`. A booking names a room or a room type, not both. `room_booked` carries `details.clash`, and `room_out_of_order` carries `details.note`. Too many guests is `validation` on `guests`: "A {type} takes at most 2 guests".

### D9. Changing a booking
- `PATCH /inn/bookings/{id}` (`inn.booking.manage`) sends the whole booking with its `version`, as EPIC-05/D7's amendment settled for reservations: the guest fields, the number of guests, the dates, and the type or room. For a `booked` booking every field may change; D8's validation and D7's availability run again, without counting the booking itself (spec "Move to dates that are full", "Changed by someone else"). The rule that the check-in date is not past applies only when it moves.
- For a `checked_in` booking only the guest's name, surname, phone and ID may change; changed dates, type or room are refused with `conflict`, `details.reason = "checked_in"`, because they change through D14 and D15. A final booking is refused with `details.reason = "not_live"`.
- Audited as `booking.changed` with the fields before and after (the ID number redacted, ARCH-006 §7).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0603 (PR #91):* a `booked` booking re-runs D8's dates and D7 only when its dates, type or room change, so a name fix on an overbooked night is not refused; more guests than the type takes is refused only when the count goes up. After check-in a different `guests` or `note` is also refused with `checked_in`; sending the stay's own room or booked type is no change. An ID left out of a change is kept on file. A named room removed or retyped between the read and the lock answers `record_changed` (or `validation` on `roomId` once removed).

### D10. Cancel and no-show
- **Cancel** (`POST /inn/bookings/{id}/cancel { note? }`): `booked → cancelled` with `endedAt`, at any time before check-in (spec "Guest cancels").
- **No-show** (`POST /inn/bookings/{id}/no-show`): `booked → no_show` with `endedAt`, once `today > checkInDate` (D3); earlier is refused with `conflict`, `details.reason = "not_started"` (spec "Guest never arrives", "No-show on the arrival date").
- Both free the booking's nights at once: neither status is live for `booking_room_no_overlap` or the count (D7). No charge is made: there is no deposit to keep (DEC-0006). Both need `inn.booking.manage`, are audited (`booking.cancelled` with the note, `booking.no-show`) and accept an `Idempotency-Key`. Nothing marks no-shows on its own: a booking whose stay has passed shows "Not closed" among the arrivals (D21) until staff close it.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0603 (PR #91):* cancel and no-show of a `checked_in` booking answer `checked_in`, and of a final one `not_live`. Neither takes a version: the conditional update on `status = booked` and the `Idempotency-Key` decide.

### D11. Check-in
- `POST /inn/bookings/{id}/check-in { roomId, idDocumentType, idNumber, version }` (`inn.booking.manage`). `idDocumentType` is `national_id`, `passport`, `driving_licence` or `other`; a blank number is refused with `validation` on `idNumber` (spec "Check in without an ID").
- **When:** D3's rule; a booking for a later date is refused with `conflict`, `details.reason = "not_arrived"` (spec "Before the arrival date"), one whose stay has passed with `details.reason = "stay_over"`.
- **Which room:** a live room of the booking's type (its own room for a room booking, unless staff choose another) whose status is `ready`. Another status is refused with `conflict`, `details.reason = "room_not_ready"`, the status and the message "Room is not ready" (spec "Room not ready"); another type with `validation` on `roomId`. The room must be free for every remaining night (D7, `booking_room_no_overlap`). `GET /inn/bookings/{id}/rooms` lists the rooms of its type free for the stay, ready ones first, with their status, so the screen can offer another ready room or wait, as v4 does.
- **Late arrival:** when `currentNight` is after `checkInDate`, the check-in date moves to `currentNight` before anything else, so nights the guest did not stay are neither charged nor held (spec "Late arrival").
- **In one transaction:** lock the booking, then the room (D1); set the guest's ID; conditional update `booked → checked_in` with `roomId`, `checkedInAt` and `checkedInById`; conditional update of the room `ready → occupied` with its log row; create the `Folio` (`open`); post the due nights, the first one included (D12). If any step refuses, nothing is written.
- The answer is the booking with its folio, so the screen offers "Take a payment" next (spec "Deposit on arrival", D17). Audited as `booking.checked-in`; accepts an `Idempotency-Key`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89) and FEATURE-0604 (PR #95):* check-in and check-out answer the stay, `{ booking, folio }`; departure and move answer the booking with contact. Check-in takes no room-type lock, since the room is of the booking's type; it locks the booking, then the room. The date refusals (`not_arrived`, `stay_over`, `checked_in`, `not_live`) come before the version check. An out-of-order room is `room_not_ready` with its `status` and `note`. `GET /inn/bookings/{id}/rooms` answers `[]` for a stay that has passed, refuses a checked-in (`checked_in`) or ended (`not_live`) booking, and lists ready rooms first, then the booked room, then by number.

### D12. Nights and the night-audit job
- A night line is `kind = night`, `nightDate`, the description "Night of 12 Dec · Deluxe Double", and the amount of the booking's room type's `nightlyRate` when it is posted (spec "Nightly charges", "Rate rises mid-stay"). Its `businessDayId` is the open business day, if one is open, for reporting.
- **`postDueNights(ctx, tx, booking)`** (in `repositories/`, used by check-in, check-out and the job) inserts every due night (D3) not yet on the folio, with `ON CONFLICT DO NOTHING` on `(folioId, nightDate)`, and answers how many it added. A night is posted once however many paths reach it (spec "The job runs twice").
- **The job** `night-audit` (`/api/cron/night-audit`) runs **every hour**, not daily (ARCH-006 §6 is corrected), because the scheduler cannot follow the check-out time admin sets. Under the advisory lock `hashtext('flamingo:cron:night-audit')` it lists the `checked_in` bookings with a due night missing and posts each in its own short transaction, adding `folio.changed`. It runs whatever the `inn` flag says, because the stays exist. Its lines have no poster (`postedById` null, D25).
- Check-in posts the first night (D11). Check-out posts what is due first, so a stay never leaves with a night the job had not reached yet (D13). A guest who leaves before the check-out time is not charged that day (spec "Leave before the check-out time"); one who stays past it on a later date of the stay is (spec "Second night").
- **Overstay:** nights on or after `checkOutDate` are never posted. A guest still in after the check-out time on the departure date shows as overdue (D21) until front desk checks them out or changes the departure (D14), which makes the night due.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0604 (PR #95):* the advisory lock is a transaction lock, so it covers only the job's listing, as `charges-sweep` does; a run that overlaps it answers `{ ran: false }`. Each stay's own transaction locks the booking and checks again that it is `checked_in` with an open folio, and `(folioId, nightDate)` with `skipDuplicates` stops a night being posted twice.

### D13. Check-out
- `POST /inn/bookings/{id}/check-out { version }` (`inn.booking.manage`), in one transaction: lock the booking, then its folio; post the due nights (D12); refuse with `conflict`, `details.reason = "balance_due"` and the balance when it is not zero (spec "Balance due"), and with `details.reason = "charge_pending"` while a gateway charge waits on the folio (spec "Charge still waiting").
- Then: conditional update `checked_in → checked_out` with `checkedOutAt` and `checkedOutById`; on an early departure, `checkOutDate` becomes the day after the last night posted, so the booking records the nights stayed (spec "Early departure"); the folio `open → closed` with `closedAt`; the room `occupied → dirty` with its log row (spec "Settled folio", "After check-out").
- Audited as `booking.checked-out`; accepts an `Idempotency-Key`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89) and FEATURE-0604 (PR #95):* a check-out, departure or move of a booking that is not checked in is `not_checked_in` while `booked` and `not_live` once ended. A refused check-out keeps the nights it posted and sends `folio.changed`, so the balance in the refusal matches the folio; with both a balance and a waiting charge the answer is `balance_due`. On an early departure the new `checkOutDate` is the day after the last night line, reversed nights included.

### D14. Changing the departure (extend and shorten)
- `POST /inn/bookings/{id}/departure { checkOutDate, version }` (`inn.booking.manage`) for a `checked_in` booking. The new date must be after `currentNight` and within 60 nights of the check-in date.
- **Later** (spec "Extend a stay"): under the type's lock, the room must be free for the extra nights (D7) and the room's type must have capacity on them. A clash on the room is refused with `conflict`, `details.reason = "room_booked"`, the clashing booking and `moveTo`: the ready rooms of any type free for the remaining stay including the extra nights, so the screen offers a move (D15; spec "Room booked after the stay"). The extra nights are posted when due (spec "Extend into a free night").
- **Earlier:** the nights after the new date are freed. Nights already posted are not reversed; a night posted for a date now outside the stay is corrected by a reversal (D18).
- Audited as `booking.departure-changed` (dates before and after).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0604 (PR #95):* the new date is after the night in progress, so a shorter stay never leaves a posted night outside it and needs no reversal. An extension posts any night already due, so an overdue guest extended is charged the night in progress at once. A type with no room left on an extra night is `no_room_free` with `details.nights`.

### D15. Moving rooms
- `POST /inn/bookings/{id}/move { roomId, rate: "keep" | "new", reason?, checkOutDate?, version }` (`inn.booking.manage`) moves a `checked_in` guest to a live, `ready` room free for every remaining night (`[currentNight, checkOutDate)`, or to a new `checkOutDate` when the move is offered by D14). Not ready is `room_not_ready`, as D11.
- **The rate** (v4 asks; the spec is silent): `keep` leaves `roomTypeId`, so later nights post at the booked type's rate (spec "Move to another type, keeping the rate"); `new` sets `roomTypeId` to the new room's type. Same-type moves need no choice. Either way the booking counts in its room's type (D7), whose capacity is checked under both types' locks.
- **In one transaction:** lock the room types, the booking, then both rooms (D1); `booking_room_no_overlap` and D7 for the new room; update the booking's `roomId` (and type, departure) with its version; the old room `occupied → dirty` and the new one `ready → occupied`, with their log rows; a `RoomMove` row with the reason. The folio stays on the booking, unchanged (spec "Guest moves", "After a move").
- Audited as `booking.moved` (rooms, rate choice).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89) and FEATURE-0604 (PR #95):* `rate` defaults to `keep`. Capacity is checked only for the nights the new room's type gains: every remaining night for a move to another type, and only the added nights for a move within one type, so a type already overbooked by an out-of-order room does not block a move inside it. A move posts any night due and always sends `folio.changed`. Moving to the guest's own room is `validation` on `roomId`. The audit entry's `rate` is `"same"` within one type.

### D16. The folio and its view
- A folio belongs to one booking (`Folio.bookingId` unique), opens at check-in (D11) and closes at check-out (D13). Its **balance** is the sum of its lines: nights and room charges positive, payments negative, a reversal the opposite of its line (ARCH-009 §3.6; spec "Two nights and a bar bill").
- `GET /inn/bookings/{id}/folio` (`inn.folio.manage`): the lines in the order posted, each with its date, kind, description, amount, who posted it (or "Night audit"), the reason of a reversal, and whether it has been reversed; then the balance due, the waiting charge if any, and the booking's guest and room (spec "Folio lines"). A closed folio stays readable.
- The folio's label for other modules is `folioLabel(folio)`: "Room 104 · Ahmed Ali", used by billing's review list (D17).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0605 (PR #97):* a booking with no folio yet answers `not_found`, "The booking has no folio until the guest checks in".
- *2027-01-02, the user's choice, FEATURE-0412's check (12.3) in EPIC-04, FEATURE-0605 (5.6):* a line also carries `reference`, its payment's: the provider's, the POS approval code or the typed one. It is null for cash and for a line that is no payment, so the folio shows the reference after the charge is confirmed too (payment-gateway spec "Check-out by CBE Birr").

### D17. Folio payments
Payments and charges are `billing`'s rows (EPIC-04/D1), so the folio payment use cases are in `billing`, in their own file, and call `inn`'s tx-scoped functions (D1); their routes are in the `inn` API module, under the folio.

- **Typed payments** (`POST /inn/folios/{id}/payments { method, entry, amount, reference?, reason? }`, `inn.folio.manage`): cash at the counter, card with the POS approval reference (with a reason while a provider is set for Card, EPIC-04/D10's amendment), or a manual entry with a reference and a reason, as on a bill (EPIC-04/D4, D10). In one transaction: `inn.lockOpenFolio` (refused with `conflict`, `details.reason = "folio_closed"` when closed); the open business day (`day_not_open`, spec "Day not open"); the amount from 1 santim to the balance due, else `validation` on `amount` with the balance (spec "More than is due"); no charge waiting (`charge_pending`); then the `Payment` (`folioId`, no tip, `takenById`, the open day) and `inn.postFolioPayment`, a `payment` line of minus the amount (spec "Deposit on arrival"). A manual payment, or a typed card with a reason, is audited as `payment.manual` and listed for review (EPIC-04/D10); the review list shows the folio's label instead of a bill.
- **Gateway charges** (`POST /inn/folios/{id}/charges { method, phone?, amount }`, `inn.folio.manage`): Telebirr, CBE Birr or card through the provider (DEC-0041, DEC-0043), as EPIC-04/D8 does for a part, with `GatewayCharge.folioId`, the amount asked (at most the balance) and no tip; `gateway_charge_one_pending_folio` allows one at a time (spec "Telebirr on the folio"). Polling, cancel, the one-time code, the webhook and the sweep reach the same charges: `getCharge`, `cancelCharge` and the code accept a folio charge for holders of `inn.folio.manage`. `settleCharge` gains the folio target: while the folio is open and the amount is at most its balance, a success inserts the `Payment` and the `payment` line; otherwise (the folio closed, or paid meanwhile) the `Payment` is recorded with `isOverpayment = true` and no line, so the balance never goes below zero, and every active holder of `inn.folio.manage` gets an `overpayment` notification for the folio (EPIC-04/D9).
- **No credit balance.** A payment never takes the balance below zero; a guest who wants to pay ahead pays as nights post or at check-out. Money owed to a guest has no line kind and no refund (DEC-0042), so D18 refuses reversals that would cause one.
- Folio payments are not revenue (ARCH-009 §6); cash ones count in the day's expected cash, which already sums bills and folios alike (EPIC-04/D7). Typed payments and charge starts accept an `Idempotency-Key`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0605 (PR #97):* more than is due is `validation` on `amount`, "The folio has 3,500.00 ETB due", with `details.balance`, for a payment and a charge start alike. Payment lines read the method's name ("Cash", "Card", "Telebirr", "CBE Birr"). A folio charge's `charge.changed` goes on `frontdesk` and `user:{requester}`, not `cashier`. A settlement that pays the folio cancels any other waiting charge on it that now asks more than is left (as EPIC-04/D9's `cancelOtherPending`); with no open day it waits for the sweep, as bill charges do. The overpayment notice goes to holders of `inn.folio.manage`, titled "Room 104 · Ahmed Ali: overpaid, 3,500.00 ETB by Telebirr", linking to `/bookings/{bookingId}`. `/charges/{id}` needs `inn.folio.manage` for a folio charge, with no requester exception. `payment.manual` and `payment.reviewed` for a folio carry the label "Room 104 · Ahmed Ali folio" and `folioId`; reviewing one sends `folio.changed`. The review entry's `bill` is nullable and it has an optional `folio` `{ id, bookingId, label }`; `Charge` has an optional `folioId`, which `settle.ts` adds for folio charges only, not `chargeView`.

### D18. Folio corrections
- `POST /inn/folios/{id}/lines/{lineId}/reverse { reason, moveTo? }` (`inn.folio.manage`) adds a `reversal` line with the opposite amount, the reason (1 to 200 characters) and `reversesId`; the original stays (spec "Wrong charge"). The folio must be open.
- Only `night` and `room_charge` lines are reversed. A `payment` line is refused with `conflict`, `details.reason = "not_reversible"`: the payment is a fixed record of money the day took (`payment_immutable`, EPIC-04/D13), so a payment typed wrong is a matter for admin's review, not the folio (spec "Reverse a payment"). A reversal is refused for a line already reversed (`already_reversed`, backed by the unique `reversesId`), and when it would take the balance below zero (`would_owe_guest`, spec "Reversal leaves the guest owed money").
- **Moving a room charge** (`moveTo: { roomId, surname }`): the same transaction finds the other room's stay (D19's surname check), locks the two bookings and folios in id order (D1), and adds a `room_charge` line for the same payment and amount to that folio (spec "Move a charge to the right room"). This needs `FolioLine.paymentId` to be unique per folio rather than overall (D25).
- Audited as `folio.reversed` (the line, the reason, and the folio it moved to).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0605 (PR #97):* `moveTo` refusals: a wrong surname is `validation` on `moveTo.surname`; `moveTo` on a night is `validation` on `moveTo`; the same room, or a charge already on that folio, is `validation` on `moveTo.roomId`; no such room or no checked-in stay in it is `room_not_occupied`. A reversal reads "Reversed: <original>" and a moved charge "<original> · from room 104"; both take the open day's `businessDayId` when there is one, and need none. The route answers 201 with the folio.

### D19. Charge to room
- **Which rooms:** `GET /inn/rooms/chargeable` (`inn.folio.charge`) lists each room with a `checked_in` booking and an open folio, as `{ roomId, number }` and nothing about the guest (spec "Room not occupied", "Waiter views a room charge").
- **The charge:** `POST /bill-parts/{id}/room-charge { roomId, surname, tip? }`, routed in the `inn` API module (`routes/room-charge.ts`) to `billing.chargeToRoom`. It needs `inn.folio.charge` (so the `inn` flag decides it; spec "Inn switched off") and billing's row rule: the bill's owner with `billing.payment.take`, or `billing.payment.take-any` (EPIC-04/D1). In one transaction: lock the bill and check the payment lock and the part as `recordPayment` does (EPIC-04/D2, D4; a waiting charge is `charge_pending`); `inn.lockStayInRoom` locks the room's booking and folio (`conflict`, `details.reason = "room_not_occupied"` when it has none); `surnameMatches` compares the typed surname with `Guest.surname`, trimmed and without regard to case (spec "Surname in other letters' case"). A mismatch is refused with `validation` on `surname`, "That surname does not match the guest in this room.", before anything is written (spec "Wrong surname").
- **Guessing:** five wrong surnames for one room within 15 minutes, counted by `ctx.limiter` per room, refuse further charges to that room for 15 minutes with `rate_limited` (spec "Too many wrong surnames"). The limiter's own fallback applies without Redis (ARCH-006 §4).
- **Posting** (spec "Posting a room charge"): `payPart` with `method = room`, `entry = room_charge` and the tip, which inserts the `Payment` (its `amount` the part's due, its tip the owner's, EPIC-04/D4) and closes the bill when no part is left (spec "Split bill with room charge"); then `inn.postRoomCharge`, one `room_charge` line of the due plus the tip, linked to the payment, described as the bill's label and part ("T2 · part 1 of 2 · tip 100 ETB"; spec "Tip on a room charge"). A part of 0 santim has nothing to post and is refused with `validation` on `partId`.
- The answer is the bill's payment view (EPIC-04), which has no guest data. Audited as `folio.posted` (room, bill, amount, tip), because a charge on the wrong room is what corrections are for; accepts an `Idempotency-Key`.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89) and FEATURE-0606 (PR #94):* `Ctx` has no `limiter`. The use case takes `RoomChargeCtx = Ctx & { limiter }`, with a port `{ check(roomId), wrongSurname(roomId) }` that the app's wiring builds on `redis().rateLimit.hit` with two keys per room: one counting wrong surnames (limit 4 in 15 minutes) and one set for 15 minutes by the fifth, read before every charge. The fifth wrong surname, and every charge while blocked, answers 429 `rate_limited` with `details.retryAfter` and a `Retry-After` header. A room id that names no live room is `not_found`. The line reads the bill's label, "· part n of m" only for two or more parts, and the tip in whole birr when it has no santim ("tip 100 ETB"); an empty label reads "Bill". `inn.folio.charge` is checked first, so the `inn` flag decides before billing's rule.
- *2026-12-28, FEATURE-0614 (PR #98):* the route checks `inn.folio.charge` before it reads the body, so with the `inn` flag off a bad body answers 403, not 422.

### D20. Housekeeping
- `POST /inn/rooms/{id}/status { to, note?, version }`:

| Change | Permission | Rule |
| --- | --- | --- |
| `dirty → cleaning`, `cleaning → ready` | `inn.room.clean` | spec "Room cleaned"; any other step is `conflict`, `details.reason = "not_allowed_now"` (spec "Skipping a step") |
| `ready`, `dirty` or `cleaning` → `out_of_order` | `inn.room.out-of-order` | a note of 1 to 200 characters (`room_ooo_note`); an occupied room is refused with `details.reason = "room_occupied"` (spec "Broken shower", "Occupied room") |
| `out_of_order → dirty` | `inn.room.out-of-order` | the note is cleared (spec "Fixed") |

- `occupied` is entered and left only by check-in, check-out and moves (D11, D13, D15). Each change writes its log row (D2).
- **Out of order** takes the room out of capacity (D7) and refuses it at booking and check-in. A booking already assigned to it keeps the room; the board flags it (D21) and front desk moves it to another room at check-in (D11).
- **Ready for an arrival:** when a room becomes `ready` and a `booked` booking assigned to it is arriving (D3), every active holder of `inn.booking.manage` gets a `room_ready_for_arrival` notification: "Room 104 is ready for Yonas Kebede" (spec "Ready for an arrival").
- **The housekeeping board** (`GET /inn/housekeeping`, `inn.room.clean` or `inn.room.view`): every live room grouped by status in the order dirty, cleaning, ready, out of order, occupied, and inside each group rooms with an arrival today first, marked "Arrival today" (spec "Arrival in a dirty room"); each with its number, floor, type, note, and when and by whom (first name) its status last changed. Arrivals with no room yet are counted per type: "2 Deluxe Double arrivals waiting for a room" (spec "Arrivals with no room yet"). No guest name, phone or ID (spec "Housekeeping views the rooms").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0607 (PR #92):* the status route and the board check "any of" their two permissions before the body is read, so a waiter or a switched-off inn gets 403, and the use case then checks the exact one. A wrong step or an occupied room carries `details.status`. The room-ready notice links to `/bookings/{id}` and also reaches admin; nothing dismisses it at check-in yet. The board always lists the five groups, in D20's order; inside each, arrivals first, then rooms by number; waiting arrivals by type name; "Arrival today" is D3's `isArriving`, so a late arrival counts. A note sent with any change is kept in `RoomStatusLog.note`; `Room.outOfOrderNote` is set only by out of order.

### D21. The room board and the booking lists
- **The room board** (`GET /inn/board`, `inn.room.view`, spec "Room board", "Morning view"): every live room with its status, its out-of-order note, its stay (booking id, guest name, check-out date, due out, overdue, and the balance for an actor holding `inn.folio.manage`) and its arrival (booking id, guest name, late); the counts of v4's chips (in house, arrivals, due out, needs cleaning, out of order, vacant and ready); the arrivals and departures lists, by-type arrivals included; and the overbooked nights of the next 30 days per type (D7). Today's words are D3's:

| List | Holds |
| --- | --- |
| Arrivals | `booked`, `checkInDate <= today`, `currentNight < checkOutDate`; "Late" when `checkInDate < today` |
| Not closed | `booked` with `checkOutDate <= currentNight`: mark no-show or cancel (D10) |
| In house | `checked_in` |
| Departures | due out (D3); "Overdue" when overdue (spec "Overdue departure") |
| Coming up | `booked` with `checkInDate > today` |
| Past | `checked_out`, `cancelled`, `no_show`, newest end first, 50 a page with a cursor |

- **Bookings** (`GET /inn/bookings?view=arrivals|in_house|departures|upcoming|past&q=&cursor=`, `inn.booking.manage`): those lists with the guest's phone, the room or type, the dates, the status and the balance; `q` matches the guest's name, surname, phone or room number. `GET /inn/bookings/{id}` is one booking, with the guest's ID for the same permission.
- Both are plain queries on `(status, checkInDate)` and the partial index of D25.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0608 (PR #93):* the arrivals chip counts only arriving bookings, while the arrivals list also holds the not-closed ones. The chips: `needsCleaning` is dirty plus cleaning, `vacantReady` ready, `outOfOrder` out of order, `inHouse` checked in, `dueOut` due out. Overbooked nights are the 30 from `currentNight`, over every type. A tile with back-to-back arrivals shows the earliest. Order: arrivals and upcoming by check-in, in house and departures by check-out, past by `COALESCE(checkedOutAt, endedAt)` descending then id; a list entry's `endedAt` is that value. Only past is paged, with an opaque cursor; a cursor the list did not give is 422 on `cursor`. `q` takes `%` and `_` literally, and a digits-only `q` also matches phones by their digits. The list shows the balance to every holder of `inn.booking.manage`; only the board limits it to `inn.folio.manage`.

### D22. Permissions and the `inn` flag
Permissions in DEC-0028's form. The three that exist keep their grants and screens; the migration `inn_permissions` grants the new ones (a test compares the rows with `SYSTEM_ROLES`); admin holds all through `*`:

| Permission | Roles | Allows |
| --- | --- | --- |
| `inn.room.view` (exists) | front_desk | The room board, `/rooms` (D21) |
| `inn.booking.manage` (exists) | front_desk | Bookings, availability, check-in, check-out, departure, moves, the guest's phone and ID, `/bookings` (D8 to D15) |
| `inn.room.clean` (exists) | housekeeping | The cleaning steps and the housekeeping board, `/housekeeping` (D20) |
| `inn.room.out-of-order` | housekeeping, front_desk | Out of order and fixed (D20) |
| `inn.folio.manage` | front_desk | The folio, its payments, charges and corrections (D16 to D18) |
| `inn.folio.charge` | waiter, bartender, cashier | The chargeable rooms and charge to room (D19) |
| `inn.room.manage` | admin | Room types, rooms and removal (D4, D5); the screen `/admin/rooms`, declared with the screen itself (FEATURE-0602, 2.6) |
| `inn.settings.manage` | admin | The check-in and check-out times (D6) |

- The phone and ID are in an answer only through `inn.booking.manage`'s routes; the board gives names and no contact; housekeeping and charge to room give neither (spec "Guest identity"). Admin's navigation lists the inn screens under Oversight.
- **The flag:** while `inn` is off for an actor, every `inn.*` permission is refused with `module-off`, the inn screens are hidden, the `frontdesk` and `housekeeping` topics are not granted, and the payment sheet does not offer "Charge to room" (it checks `can(actor, "inn.folio.charge")`; spec "Inn switched off"). Rows stay: the night-audit job still posts (D12), and `settleCharge` still settles a folio charge (D17).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0602 (PR #90):* the `/admin/rooms` screen is declared on `inn.room.manage` by the frontend task 2.6, together with its `STAFF_SCREENS` entry, since a UI test requires both.

### D23. Live signals, notifications and idempotency
| Action | Signal and topics |
| --- | --- |
| Room type or room added, changed, removed; room status changed | `room.changed` on `frontdesk`, `housekeeping` |
| Booking created, changed, cancelled, no-show, departure changed | `booking.changed` on `frontdesk`, `housekeeping` |
| Check-in, check-out, move | `booking.changed`, `room.changed` (each room) and `folio.changed` on `frontdesk`; the room and booking also on `housekeeping` |
| Night posted, folio payment, reversal | `folio.changed` on `frontdesk` |
| Folio charge started, ended, settled | `charge.changed` on `frontdesk` and `user:{requester}` (EPIC-04/D14), and `folio.changed` |
| Charge to room | `bill.changed` on `floor`, `cashier` (from `payPart`) and `folio.changed` on `frontdesk` |
| Room ready for an arrival; late folio overpayment | the notification on each recipient's `user:{id}` (EPIC-03/D7) |

- `room.changed`, `booking.changed` and `folio.changed` are new signal types, `{ type, id }` (DEC-0039). Changing the settings sends no signal: screens read them when they open.
- `NotificationKind` gains `room_ready_for_arrival`; the folio overpayment reuses `overpayment`.
- Create, cancel, no-show, check-in, check-out, folio payment, folio charge start, reversal and charge to room accept an `Idempotency-Key` (DEC-0038). The other writes are version-checked.

### D24. Audit
- Transactional entries (ARCH-006 §7). Entity types `room-type`, `room` and `booking` are added beside the existing `folio`. Actions: `room-type.created`, `room-type.changed`, `room.created`, `room.changed`, `room.removed`, `booking.created`, `booking.changed`, `booking.cancelled`, `booking.no-show`, `booking.checked-in`, `booking.checked-out`, `booking.departure-changed`, `booking.moved`, `folio.posted` (charge to room), `folio.reversed`, and `settings.inn-changed`. Manual folio payments use EPIC-04's `payment.manual`.
- The ID number is redacted by `AUDIT_REDACTED_KEYS` (`idNumber`); the phone is kept, as front desk needs to see who was booked. Nights, typed folio payments, gateway settlements and room status changes are not audited: their rows record who and when, and `FolioLine` and `RoomStatusLog` are append-only.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0603 (PR #91) and FEATURE-0606 (PR #94):* `booking.*` entries keep a snapshot of the booking (status, names, phone, ID type, `idNumber` redacted, guests, dates, type, room, note); `booking.cancelled` keeps `{ status, note }` and `booking.no-show` `{ status }`. `folio.posted` is labelled "Room 104 · Ahmed Ali" and keeps the line, room, booking, bill, part, payment, amount and tip.

### D25. Database rules
One migration, `inn_stays`, made with `--create-only`, adds what `init` lacks; `inn_permissions` grants D22's permissions.

| Rule | Enforced by |
| --- | --- |
| Who checked in and out, and when a booking ended | `Booking.checkedInById`, `checkedOutById` (FK to `User`, `Restrict`), `Booking.endedAt`; `Booking`'s relations to `User` are named `BookingCreator`, `BookingCheckIn` and `BookingCheckOut` (Prisma names only) |
| A stay has its room and who checked it in | CHECK `booking_stay_shape`: `checked_in` and `checked_out` imply `roomId`, `checkedInAt` and `checkedInById`; `checked_out` implies `checkedOutAt` and `checkedOutById`; `booked`, `cancelled` and `no_show` have no `checkedInAt` |
| An ended booking says when | CHECK `booking_ended_at`: `endedAt` is set exactly when `status IN ('cancelled', 'no_show')` |
| Guests and length are sane | CHECK `booking_guests` (`guests` 1 to 20), CHECK `booking_length` (at most 60 nights) |
| A closed folio says when | CHECK `folio_closed_at`: `closedAt` is set exactly when `status = 'closed'` |
| The night audit posts its own nights | `FolioLine.postedById` nullable; CHECK `folio_line_poster`: null only for `night` lines |
| A payment is on a folio once; a room charge once per folio | `FolioLine.paymentId`'s unique index replaced by unique `(folioId, paymentId)` and partial unique `folio_line_payment_once` on `(paymentId)` where `kind = 'payment'`; `Payment.folioLine` becomes `folioLines` (D18) |
| Texts are not blank | CHECKs `guest_names` (`fullName`, `surname`), `guest_id_document` (type and number both or neither), `room_type_name`, `room_number_shape`, `folio_line_description` |
| A status change changes something | CHECK `room_status_log_change` (`from <> to`) |
| The times are times | CHECK `venue_settings_inn_times`: both match `^([01][0-9]|2[0-3]):[0-5][0-9]$` |
| Lists and counts are cheap | partial index `booking_live_by_dates` on `(checkInDate, checkOutDate)` where `status IN ('booked', 'checked_in')`; index `(roomId, checkInDate)` |
| A new notification kind | `NotificationKind` gains `room_ready_for_arrival` |

- `booking_room_no_overlap`, `booking_dates`, `room_number_live`, `room_type_rate`, `room_ooo_note`, `folio_line_shape` and the append-only triggers stay as `init` made them. Capacity by type (D7), the reversal's amount and the balance rules (D17, D18) are the domain's, under row locks, because they span rows.
- Contracts in `@waldo/contracts`: `inn.ts` (room type, room, the settings, availability, the booking view with and without contact, create, change, cancel, check-in with the ID document types, departure, move, the folio view, folio payment and charge inputs, reversal, the chargeable rooms, the room charge input, the board, the lists, the housekeeping board, and the conflict reasons of D5 to D20), the three signals, the notification kind and D24's vocabulary.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0601 (PR #89):* `guest_id_document` also refuses a blank number, and `FolioLine.postedBy` keeps `ON DELETE RESTRICT`. `INN_CONFLICT_REASONS` gains `not_checked_in` (D13).

### D26. Screens
v4's screens, without the deposit, the typed rate and the folio charges (Context):

- **`/rooms`** (front desk, 768 px; admin's Oversight; v4's `desk0V`): the chips with counts, the room tiles with status and guest, the legend, the arrivals and departures beside them, and the overbooked warning. A tile opens the room: book, check in, check out, change departure or move, the folio, cancel or no-show.
- **`/bookings`** (v4's `bookingsV`): the lists of D21 with search; **`/bookings/[id]`**: the booking and its folio.
- **The booking form** (v4's `bookM`): guest name and surname, phone, guests, dates, a type ("Any Deluxe Double") or a room with the free counts from D7, note; "Book and check in" chains D8 and D11 for a walk-in. The clashing night or booking shows in the form.
- **Check-in:** the ID fields and the room picker; "Room is not ready" offers another ready room or waiting (v4). **Check-out** (v4's `coask`): the folio, "Take payment of {balance} by" Cash, Card, Telebirr or CBE Birr, then "Check out". **Change departure or move** (v4's `chgask`), with the keep-rate choice and the offered move.
- **The folio:** its lines and balance, "Take a payment" (typed or through the provider, with the waiting-for-guest sheet of EPIC-04), and "Reverse" with the reason and an optional room to move it to.
- **`/housekeeping`** (housekeeping, 375 px; v4's housekeeping screen): Needs cleaning, Cleaning, Clean and ready and Out of order, "Start cleaning", "Room is clean", "Report a problem" (Plumbing, Electrical, other, with a note) and "Fixed, back in service".
- **`/admin/rooms`** (v4's `roomsV`): the room types with their guests and rates, and the rooms; the check-in and check-out times.
- **The payment sheet** (EPIC-04/D15): "Charge to room" beside the other methods while the actor holds `inn.folio.charge`: the room picker, the surname, the tip.

### D27. Demo seed
`pnpm db:seed` adds v4's inn: four types (Standard, 2 guests, 2,400 ETB; Twin, 2, 2,800 ETB; Deluxe, 3, 3,600 ETB; Suite, 4, 5,500 ETB) and its fourteen rooms (101 to 106, 201 to 206, 301, 302), with 105 and 103 dirty, 106 cleaning and 205 out of order ("Plumbing: shower is leaking"); and its bookings relative to today, made by the demo front desk (Ruth Assefa): in house in 101 (Selam Haile), 102 (Daniel Mekonnen, due out today), 201 (Sara Johnson), 204 (Robel Girma) and 301 (Ahmed Ali); checked out today from 103 (Feven Mamo); arriving today in 105 (Yonas Kebede, so housekeeping sees an arrival in a dirty room) and 202 (Martha Tadesse); later in 203, 302 and 104, and one Twin by type (Bereket Solomon). In-house folios carry their due nights (D12), cash payments on the open demo day where v4 has deposits, and Ahmed Ali's folio a room charge from a bar tab, "Ahmed Ali (room 301)", served and charged by Hana Girma.

- It creates no table bill and no reservation: the one new bill is a tab, so it uses none of the tables the other seeds use (L1 to L5, T1 to T3, V1, V2, B1) and touches no `Reservation`. Payments and the tab are added only while the demo business day is open, as the payments seed does (FEATURE-0412); without one the folios keep their balances and the checked-out stay is left out.
- It matches rooms on number, types on name and bookings on guest name and check-in date, adds only what is missing, writes the rows as the use cases would (so every CHECK of D25 and `booking_room_no_overlap` hold), writes no audit entries, and refuses to run in production, as the other demo seeds do.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-28, FEATURE-0613 (PR #96):* 105 and 106 are created dirty with no log row for it, as they have no previous guest. Deposits are paid on the open demo day, at most the balance due then, and only for stays already checked in, since a booking has no folio before check-in. 204 is occupied, not dirty. v4's laundry and minibar charges are left out (Q-14). The guests' ID numbers are made up. Later nights have no poster, as the job posts them.

## Risks / Trade-offs

- **[Counting by type can accept a stay no single room can hold]** → With room bookings pinned, two half stays may fit the count but need two rooms. Check-in lists only rooms free for the whole stay (D11); when there is none, front desk checks in and moves on the night it changes (D15).
- **[Out of order overbooks a type]** → It is never refused, because the room is broken either way (D20); the board lists the overbooked nights (D21).
- **[`billing` calls `inn`]** → A required module calls a switchable one, as it calls `lounge` (EPIC-05). The calls are tx-scoped writes with no permission check of their own; the use cases that reach them check `inn.*`, so the flag still decides.
- **[Overstay is not charged on its own]** → The board marks it overdue (D12, D21); charging needs a departure change.
- **[No credit balance]** → A guest cannot prepay nights not yet posted (D17), and a paid night posted by mistake cannot be reversed (D18). Both keep the folio free of money the system cannot return.
- **[The surname can be guessed]** → The limit (D19) slows guessing; every charge is audited with who made it, and front desk can move it (D18).
- **[An hourly job]** → A night can reach the folio up to an hour after the check-out time; check-out posts it first (D13), so no stay leaves without it.

## Migration Plan

1. `inn_stays` and `inn_permissions`, made with `--create-only` (D25). Existing rows pass the new CHECKs: no booking, folio or room exists outside tests before this epic.
2. `pnpm db:seed` gains the demo inn (D27).
3. Rollback: deploy the previous build. The new columns are nullable, and the new rules refuse only states the previous build never creates.

## Open Questions

Each has a proposed default, which the design above uses until the user answers.

- **Check-in and check-out times (Q-05).** Proposed: 14:00 and 11:00, admin-editable (D3, D6).
- **When a night is charged.** Proposed: a guest still checked in at the check-out time stays that night, with no grace period; a late check-out is forgiven by reversing the night (D3, D12, D18). Alternative: a grace hour.
- **Nights before a late arrival.** Proposed: not charged; the check-in date moves to the arrival (D11). Alternative: charge every booked night.
- **The rate after a move to another type.** Proposed: staff choose to keep the guest's rate or take the new room's, as v4 asks (D15). Alternative: always the new room's.
- **Paying ahead and credit balances.** Proposed: a folio payment is at most the balance due, a reversal may not leave the folio owing the guest, and a late provider confirmation on a settled folio is an overpayment for review (D17, D18).
- **Folio payments when no business day is open.** Proposed: refused, as every payment is (`payment_on_open_day`, DEC-0008); front desk does not open the day, though admin can give its role `settings.day.open`.
- **Reversing a payment line.** Proposed: not allowed; payments are fixed and a mistyped one goes through admin's review (D18).
- **Moving a charge to the right room.** Proposed: a reversal may re-post a room charge to another room's folio with that guest's surname (D18). Alternative: reversal only.
- **The surname field.** Proposed: a separate surname, filled with the last word of the name (D8).
- **Wrong surnames.** Proposed: five per room in 15 minutes, then 15 minutes refused (D19).
- **Limits on a booking.** Proposed: at most 60 nights, starting at most 365 days ahead (D8).
- **Changing a booked room's type or removing it.** Proposed: refused while a live booking is assigned to it, and when its type would be left short (D5).
