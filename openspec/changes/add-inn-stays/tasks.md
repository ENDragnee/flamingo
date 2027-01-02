# Tasks

Built after EPIC-11, in its module layout (DEC-0044). FEATURE-0601 is the base. FEATURE-0602 to FEATURE-0608 and the seed (FEATURE-0613) then run as parallel backend lanes, each in its own files, so lanes meet only in one line each of the `index.ts` files:

| Lane | `packages/core/src/inn/` | `packages/api/src/modules/inn/routes/` | `apps/web/src/server/api/inn/` | Edits outside `inn` |
| --- | --- | --- | --- | --- |
| 0602 rooms | `services/rooms.ts`, `services/settings.ts`, `repositories/rooms.ts` | `rooms.ts` | `rooms.ts` | none |
| 0603 bookings | `services/bookings.ts`, `repositories/bookings.ts` | `bookings.ts` | `bookings.ts` | none |
| 0604 stays | `services/stays.ts`, `services/night-audit.ts`, `repositories/stays.ts` | `stays.ts` | `stays.ts` | none: the `night-audit` job is `apps/web/src/server/api/inn/night-audit.ts`, which `platform.ts` registers (design.md D1, amendment) |
| 0605 folio | `services/folio.ts`, `repositories/folio.ts` | `folio.ts` | `folio.ts` | `billing`: a new `services/folio-payments.ts`, and `services/settle.ts`, `services/charges.ts`, `services/review.ts`, `repositories/charges.ts`, `repositories/payments.ts` for the folio target |
| 0606 charge to room | `services/room-charge.ts`, `repositories/room-charge.ts` | `room-charge.ts` | `room-charge.ts` | `billing`: a new `services/room-charge.ts` |
| 0607 housekeeping | `services/housekeeping.ts`, `repositories/housekeeping.ts` | `housekeeping.ts` | `housekeeping.ts` | none |
| 0608 board and lists | `services/board.ts`, `repositories/board.ts` | `board.ts` | `board.ts` | none |
| 0613 seed | — | — | — | `apps/web/scripts/demo-inn.ts`, one line in `apps/web/scripts/seed-demo.mjs` |

The base leaves one `// FEATURE-06NN` comment line per lane in `packages/core/src/inn/index.ts` and in `packages/core/src/billing/index.ts` (0605, 0606), mounts every route file as an empty router, and has every wiring file export `undefined`. Each lane replaces its own line. The deps signatures in `packages/api/src/modules/inn/deps.ts` are the base's; changing one is a shared edit for the coordinator. `openapi.json` and the generated client are regenerated after the lanes merge. Each lane's frontend tasks build against `@waldo/contracts`; screens that use more than one lane are their own groups (FEATURE-0609 to FEATURE-0612), so no backend lane waits for a screen.

## 1. FEATURE-0601 · Schema, permissions, contracts and the module

- [x] 1.1 [backend] Check that the models in `inn.prisma` and `VenueSettings.checkInTime` and `checkOutTime` match ARCH-009 §3.6 and design.md D2 and D3, and that `init` has `room_number_live`, `room_type_rate`, `room_ooo_note`, `booking_dates`, `booking_room_no_overlap`, `folio_line_shape`, the unique `(folioId, nightDate)` and the append-only triggers; verify with DB tests that two live bookings of one room on one night fail, back-to-back stays pass, a cancelled booking does not hold its nights, and a folio line cannot be updated or deleted
- [x] 1.2 [backend] Add the migration `inn_stays` from design.md D25 (the `Booking` columns and named relations, the CHECKs, the nullable `FolioLine.postedById`, the per-folio payment uniqueness, the indexes and the `room_ready_for_arrival` notification kind); verify with DB tests that each new constraint refuses a bad row and accepts a good one, and that one payment can have a room charge line on two folios but not two on one
- [x] 1.3 [backend] Add the permissions of design.md D22 with their grants in `SYSTEM_ROLES` and the migration `inn_permissions`; verify with a unit test that front desk holds view, booking, out of order and folio, housekeeping holds clean and out of order, waiters, bartenders and cashiers hold only `inn.folio.charge`, only admin manages rooms and settings, and every `inn.*` permission is refused with `module-off` while the `inn` flag is off
- [x] 1.4 [backend] Add the `inn.ts` contracts, the `room.changed`, `booking.changed` and `folio.changed` signals, the `room_ready_for_arrival` notification and the audit vocabulary of design.md D23 to D25, and regenerate the client; verify the contract tests and `pnpm api:contract:check` pass, and that the booking view without contact has no phone or ID
- [x] 1.5 [backend] Create the `inn` module in `packages/core/src/inn/`, `packages/api/src/modules/inn/` and `apps/web/src/server/api/inn.ts` with the lane files and slots above, the domain functions of design.md D1 (`localDay`, `nightsOf`, `canCheckIn`, `canMarkNoShow`, `isDueOut`, `isOverdue`, `dueNights`, `freeByNight`, `folioBalance`, `canReverse`, `surnameMatches`, the D2 transitions and the view mappers), and the shared repositories: the inn settings, `lockRoomType`, `lockBooking`, `lockRoom`, `lockOpenFolio`, the occupancy and capacity counts of D7, `setRoomStatus` with its log row, `postDueNights`, and `services/shared.ts` (permission constants, refusals, signal and audit helpers); verify the domain with unit tests (at 09:00 the current night is yesterday and at 11:00 today; 12 to 14 December is two nights; a guest booked from yesterday is still arriving until the stay ends; occupancy below capacity on every night is free) and that `pnpm lint:depcruise` and `pnpm lint:layers` pass

## 2. FEATURE-0602 · Room types, rooms and the inn settings (room-inventory)

Depends on: FEATURE-0601.

- [x] 2.1 [backend] Add room types: add and edit with the version check and the validation of design.md D4; verify the "Add a room type", "Duplicate type name", "Rate not positive" and "Not allowed" scenarios
- [x] 2.2 [backend] Add rooms: add and edit, the type change with its booking and capacity refusals (design.md D5); verify the "Add a room", "Duplicate room number" and "Change the type of a booked room" scenarios
- [x] 2.3 [backend] Add room removal (design.md D5); verify the "Room with a future booking" and "Remove a free room" scenarios
- [x] 2.4 [backend] Add `GET` and `PATCH /inn/settings` (design.md D6); verify the "Default times" and "Admin changes the times" scenarios, that `GET` answers holders of view, booking, clean or settings, and that `PATCH` is version-checked and audited
- [x] 2.5 [backend] Add the routes, the `room.changed` signals and the audit entries of design.md D23 and D24 for this feature; verify the "Rate rises mid-stay" scenario's rate half (a rate change rewrites no line) and each entry
- [x] 2.6 [frontend] Add `/admin/rooms` (design.md D26): room types, rooms and the times, declared as the screen of `inn.room.manage` with its navigation entry under Oversight; verify the "Add a room type" and "Duplicate room number" scenarios with Playwright

## 3. FEATURE-0603 · Bookings: create, availability, change, cancel and no-show (room-bookings)

Depends on: FEATURE-0601.

- [x] 3.1 [backend] Add `createBooking` by type or by room with the guest, the validation and the dates of design.md D3 and D8; verify the "Book by room type", "Book a specific room", "Too many guests", "Dates the wrong way round" and "Not allowed" scenarios
- [x] 3.2 [backend] Add the availability rule of design.md D7 under the room type's lock, with `23P01` on `booking_room_no_overlap` mapped to `room_booked`, and `GET /inn/availability`; verify the "Fully booked type", "Room already booked", "Back to back", "Room out of order" and "Two staff at once" scenarios
- [x] 3.3 [backend] Add `changeBooking` with the whole booking and its version, and the guest-only change after check-in (design.md D9); verify the "Move to dates that are full" and "Changed by someone else" scenarios, and that a checked-in booking's dates are refused with `checked_in`
- [x] 3.4 [backend] Add cancel and no-show (design.md D10); verify the "Guest cancels", "Guest never arrives" and "No-show on the arrival date" scenarios with a fixed clock
- [x] 3.5 [backend] Add `GET /inn/bookings/{id}`, the routes, the `booking.changed` signals, `Idempotency-Key` on create, cancel and no-show, and the audit entries of design.md D23 and D24; verify a repeated create with the same key saves one booking, and the `booking.created`, `booking.changed` and `booking.cancelled` entries

## 4. FEATURE-0604 · Stays: check-in, nights, check-out, departure and moves (room-bookings, guest-folio)

Depends on: FEATURE-0601.

- [x] 4.1 [backend] Add `checkIn` with the ID, the room choice, the late-arrival rule, the folio and the first night, in one transaction (design.md D11), and `GET /inn/bookings/{id}/rooms`; verify the "Check in by room type", "Room not ready", "Before the arrival date", "Late arrival" and "Check in without an ID" scenarios, and that a refused check-in writes nothing
- [x] 4.2 [backend] Add the `night-audit` job, hourly under its advisory lock (design.md D12), registered in `apps/web/src/server/api/platform.ts`; verify the "Second night", "The job runs twice" and "Rate rises mid-stay" scenarios with a fixed clock, and that a night past the departure date is never posted
- [x] 4.3 [backend] Add `checkOut` posting the due nights first (design.md D13); verify the "Balance due", "Settled folio", "Early departure", "Charge still waiting", "Leave before the check-out time" and "After check-out" scenarios
- [x] 4.4 [backend] Add the departure change, later and earlier, with the offered move (design.md D14); verify the "Room booked after the stay" and "Extend into a free night" scenarios
- [x] 4.5 [backend] Add `moveRoom` with the rate choice (design.md D15); verify the "Guest moves", "Move to another type, keeping the rate" and "After a move" scenarios
- [x] 4.6 [backend] Add the routes, the signals, `Idempotency-Key` on check-in and check-out, and the `booking.checked-in`, `booking.checked-out`, `booking.departure-changed` and `booking.moved` audit entries (design.md D23, D24); verify each entry, that the ID number is redacted, and a replayed check-in

## 5. FEATURE-0605 · The folio: view, payments and corrections (guest-folio)

Depends on: FEATURE-0601.

- [x] 5.1 [backend] Add `GET /inn/bookings/{id}/folio` and `folioLabel` (design.md D16); verify the "Two nights and a bar bill" scenario
- [x] 5.2 [backend] Add `postFolioPayment` to `inn` and the typed folio payments in `billing`'s `services/folio-payments.ts` (design.md D17); verify the "Deposit on arrival", "More than is due" and "Day not open" scenarios, that a manual one is listed for review with the folio's label and audited, and that cash folio payments count in the day close's expected cash
- [x] 5.3 [backend] Add gateway charges on a folio: start, poll, code, cancel, and `settleCharge`'s folio target with the overpayment rule (design.md D17); verify the "Telebirr on the folio" scenario with the simulated provider, and that a confirmation after check-out records an overpayment with no line and notifies front desk
- [x] 5.4 [backend] Add reversals and moving a room charge to another room (design.md D18); verify the "Wrong charge", "Move a charge to the right room", "Reverse a payment" and "Reversal leaves the guest owed money" scenarios
- [x] 5.5 [backend] Add the routes, the `folio.changed` and `charge.changed` signals, `Idempotency-Key` on payments, charge starts and reversals, and the `folio.reversed` entry (design.md D23, D24); verify a replayed payment records one `Payment`
- [x] 5.6 [backend] Add the payment's `reference` to `FolioLine` (design.md D16, 2027-01-02 amendment); verify the payment-gateway scenario "Check-out by CBE Birr" through the API with the simulated provider, and that cash and nights have none

## 6. FEATURE-0606 · Charge to room (guest-folio)

Depends on: FEATURE-0601.

- [x] 6.1 [backend] Add `GET /inn/rooms/chargeable` (design.md D19); verify the "Room not occupied" scenario and that the answer has no guest data
- [x] 6.2 [backend] Add `lockStayInRoom` and `postRoomCharge` to `inn`, and `chargeToRoom` in `billing`'s `services/room-charge.ts` through `payPart` (design.md D19); verify the "Wrong surname", "Surname in other letters' case", "Split bill with room charge", "Tip on a room charge" and "Waiter views a room charge" scenarios, and that a refused charge leaves the part due and the folio unchanged
- [x] 6.3 [backend] Add the wrong-surname limit (design.md D19); verify the "Too many wrong surnames" scenario with Redis off and on
- [x] 6.4 [backend] Add `POST /bill-parts/{id}/room-charge` in the `inn` API module, the signals, `Idempotency-Key` and the `folio.posted` entry (design.md D19, D23, D24); verify the "Inn switched off" scenario's server half and that a replayed charge posts one line

## 7. FEATURE-0607 · Housekeeping (housekeeping)

Depends on: FEATURE-0601.

- [x] 7.1 [backend] Add the room status changes of design.md D20 with their permissions and log rows; verify the "Room cleaned", "Skipping a step", "Not allowed", "Broken shower", "Occupied room" and "Fixed" scenarios, and that an out-of-order room is refused at booking and check-in
- [x] 7.2 [backend] Notify front desk when a room with an arrival becomes ready (`room_ready_for_arrival`, design.md D20); verify the "Ready for an arrival" scenario
- [x] 7.3 [backend] Add `GET /inn/housekeeping` (design.md D20); verify the "Arrival in a dirty room", "Arrivals with no room yet" and "Housekeeping views the rooms" scenarios
- [x] 7.4 [backend] Add the routes and the `room.changed` signals (design.md D23); verify a status change reaches the `frontdesk` and `housekeeping` topics
- [x] 7.5 [frontend] Add `/housekeeping` (design.md D26): the groups, "Start cleaning", "Room is clean", "Report a problem" and "Fixed, back in service", with live refresh on the `housekeeping` topic; verify the "Room cleaned", "Broken shower" and "Arrival in a dirty room" scenarios with Playwright at phone width

## 8. FEATURE-0608 · The room board and the booking lists (room-bookings)

Depends on: FEATURE-0601.

- [x] 8.1 [backend] Add `GET /inn/board` with the stays, arrivals, chips and overbooked nights of design.md D21; verify the "Morning view" and "Overdue departure" scenarios with a fixed clock, and that the balance is there only for `inn.folio.manage`
- [x] 8.2 [backend] Add `GET /inn/bookings` with the views, search and paging of design.md D21; verify each view's rows with a fixed clock (a late arrival, a booking not closed, a stay due out), and that the phone is there
- [x] 8.3 [backend] Check the `inn` flag end to end (design.md D22): every inn route and the room charge refuse with `module-off`, and the `frontdesk` and `housekeeping` topics are not granted, while it is off; verify the "Inn switched off" scenario's server half
- [x] 8.4 [frontend] Add `/rooms` and `/bookings` with `/bookings/[id]` (design.md D26): the chips, tiles, arrivals and departures, the lists and search, live refresh on the `frontdesk` topic, and admin's Oversight entries; verify the "Morning view" and "Inn switched off" scenarios with Playwright at tablet width

## 9. FEATURE-0609 · The booking form, cancel and no-show (room-bookings)

Depends on: FEATURE-0603, FEATURE-0608.

- [x] 9.1 [frontend] Add "New booking" and "Change" with the free counts, the clashing night or booking in the form, and "Book and check in" (design.md D26); verify the "Book by room type" and "Fully booked type" scenarios with Playwright
- [x] 9.2 [frontend] Add "Cancel or no-show" on a booking (design.md D26); verify the "Guest cancels" and "Guest never arrives" scenarios with Playwright

## 10. FEATURE-0610 · Check-in, departure and moves (room-bookings)

Depends on: FEATURE-0604, FEATURE-0608.

- [x] 10.1 [frontend] Add check-in with the ID and the room picker, and "Room is not ready" with another ready room (design.md D26); verify the "Check in by room type" and "Room not ready" scenarios with Playwright
- [x] 10.2 [frontend] Add "Change departure or move" with the offered move and the rate choice (design.md D26); verify the "Room booked after the stay" and "Guest moves" scenarios with Playwright

## 11. FEATURE-0611 · The folio and check-out (guest-folio)

Depends on: FEATURE-0604, FEATURE-0605, FEATURE-0608.

- [x] 11.1 [frontend] Add the folio on `/bookings/[id]` and the room tile: lines, balance, "Take a payment" (typed, and through the provider with the waiting-for-guest sheet), and "Reverse" with the reason and the room to move to (design.md D26); verify the "Deposit on arrival", "Telebirr on the folio" and "Wrong charge" scenarios with Playwright
- [x] 11.2 [frontend] Add check-out with the folio and "Take payment of {balance} by" (design.md D26); verify the "Balance due" and "Settled folio" scenarios with Playwright

## 12. FEATURE-0612 · Charge to room in the payment sheet (guest-folio)

Depends on: FEATURE-0606, FEATURE-0402.

- [x] 12.1 [frontend] Add "Charge to room" to the payment sheet while the actor holds `inn.folio.charge`: the room picker, the surname and the tip (design.md D26); verify the "Room not occupied", "Wrong surname", "Split bill with room charge" and "Inn switched off" scenarios with Playwright at phone width

## 13. FEATURE-0613 · Seed data

Depends on: FEATURE-0601.

- [x] 13.1 [backend] Extend `pnpm db:seed` with the demo inn of design.md D27 in `apps/web/scripts/demo-inn.ts`; verify a second run changes nothing, it adds no table bill and no reservation, every CHECK and `booking_room_no_overlap` hold, and it refuses to run in production

## 14. FEATURE-0614 · Finish and full check

Depends on: FEATURE-0602, FEATURE-0603, FEATURE-0604, FEATURE-0605, FEATURE-0606, FEATURE-0607, FEATURE-0608, FEATURE-0609, FEATURE-0610, FEATURE-0611, FEATURE-0612, FEATURE-0613.

- [x] 14.1 [shared] Correct ARCH-003 (the `inn` module, and `billing` calling it), ARCH-005 §2 (the inn permissions), ARCH-006 §3, §6 and §7 (the signals, the hourly `night-audit` job, the audit actions) and ARCH-009 (§2.3 and §3.6 for the new columns and the folio line uniqueness, §4's Booking and Room machines, §5's new rules) for what this epic built, and update `STATUS.md`
- [ ] 14.2 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm typecheck`, `pnpm test` (at concurrency 1, with Redis off and on) and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-inn-stays` after review, so its specs move into `openspec/specs/`.
- Update the epic 6 status in `openspec/roadmap.md`.
