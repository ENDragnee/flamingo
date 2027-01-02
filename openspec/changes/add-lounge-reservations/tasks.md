# Tasks

Built after EPIC-11, in its module layout (DEC-0044). FEATURE-0501 is the base; FEATURE-0502 to FEATURE-0505 and the seed (FEATURE-0507) then run as parallel lanes, each in its own files: its use cases in `packages/core/src/lounge/services/`, its queries in `repositories/`, and its routes in their own file under `packages/api/src/modules/lounge/routes/`, so lanes meet only in one line each of the `index.ts` files.

## 1. FEATURE-0501 · Schema, permissions, contracts and the module

- [x] 1.1 [backend] Check that `Reservation` and `VenueSettings.reservationDefaultMinutes` in `packages/db` match ARCH-009 §3.5 and design.md D2 and D4, and that `init` has `reservation_times`, `reservation_party`, `reservation_place` and `reservation_no_overlap`; verify with DB tests that two booked reservations on one table with overlapping windows fail, back-to-back windows pass, and a cancelled one does not block its window
- [x] 1.2 [backend] Add the migration `lounge_reservations` from design.md D15 (`seatedAt`, `seatedById`, `endedAt`, the CHECKs, the indexes and the `reservation_seated` notification kind); verify with DB tests that each new constraint refuses a bad row and accepts a good one
- [x] 1.3 [backend] Add the permissions from design.md D12 with their grants in `SYSTEM_ROLES` and the migration `lounge_permissions`; verify with a unit test that waiters and front desk hold view, book and seat, only front desk holds `lounge.reservation.contact`, only admin manages the settings, and every `lounge.*` permission is refused with `module-off` while the `lounge` flag is off
- [x] 1.4 [backend] Add the `lounge.ts` contracts, the `reservation.changed` signal, the `lounge` realtime area with its `REALTIME_AREA_ACCESS`, the `reservation_seated` notification and the audit vocabulary of design.md D13 to D15, and regenerate the client; verify the contract tests and `pnpm api:contract:check` pass
- [x] 1.5 [backend] Create the `lounge` module in `packages/core/src/lounge/` (`domain/`, `services/`, `repositories/`, `index.ts`), `packages/api/src/modules/lounge/` (`deps.ts`, `index.ts`) and `apps/web/src/server/api/lounge.ts` as DEC-0044 lays them out, with the domain functions of design.md D1 (`reservationWindow`, `overlaps`, `capacityWarning`, `canSeat`, `canMarkNoShow`, `isLate`, `seatableTables`) and the D2 transitions; verify them with unit tests (a 21:00 booking for 3 hours ends at 00:00 local time; windows that only touch do not overlap; seating opens 2 hours before the start) and that `pnpm lint:depcruise` passes

## 2. FEATURE-0502 · Booking: create, change, overlap and warnings (lounge-reservations)

Depends on: FEATURE-0501.

- [x] 2.1 [backend] Add `createReservation` for a table or a section with the validation and times of design.md D3 and the default length of D4, locking the table or section row `FOR SHARE`; verify the "Book a VIP table", "Book a section", "Missing details", "Start in the past", "Not allowed" and "No length given" scenarios
- [x] 2.2 [backend] Add the overlap rule of design.md D5: the pre-check with the clashing booking in `details`, and `23P01` on `reservation_no_overlap` mapped to the same answer; verify the "Overlapping booking", "Back to back", "Two staff at once" and "Ended reservations free the table" scenarios
- [x] 2.3 [backend] Add the capacity and section-full warnings with their confirmations (design.md D6); verify the "Too many guests", "Confirmed over capacity" and "Lounge looks full" scenarios
- [x] 2.4 [backend] Add `changeReservation` for booked reservations with the version check, running D5 and D6 again (design.md D7); verify the "Move to a clashing time", "Change after seating" and "Changed by someone else" scenarios
- [x] 2.5 [backend] Add the default-length setting (`PATCH /api/v1/lounge/settings`, `lounge.settings.manage`, design.md D4); verify the "Admin changes the default" scenario and that the change is audited and version-checked
- [x] 2.6 [backend] Refuse removing a section while a booked section reservation has not ended, in the `venue` module (design.md D15); verify with a server test beside FEATURE-0206's table-removal test
- [x] 2.7 [backend] Add the booking routes, the `reservation.changed` signals, `Idempotency-Key` on create and the audit entries of design.md D13 and D14 for this feature; verify a repeated create with the same key returns the first answer and saves one reservation, and the `reservation.created` and `reservation.changed` entries
- [ ] 2.8 [frontend] Add the "New reservation" and "Change" form on `/reservations` (design.md D16) with the overlap message and the capacity and section-full confirmations; verify the "Book a VIP table", "Overlapping booking" and "Too many guests" scenarios with Playwright at phone width
- [x] 2.9 [backend] Add `GET /reservations/places` for `lounge.reservation.book`: the live sections in order with their live tables' id, label and seats (design.md D3, amended); verify front desk, waiters and admin can read it and others can't, removed tables are left out, and it follows the `lounge` flag
- [x] 2.10 [backend] Let `PATCH /reservations/{id}` leave the phone out, keeping the saved one (design.md D7, amended); verify a change without the phone, a change with a new one, and that a waiter's answer hides it

## 3. FEATURE-0503 · Seating (lounge-reservations)

Depends on: FEATURE-0501.

- [x] 3.1 [backend] Add `openBillForSeating(ctx, tx, { tableId, ownerId })` to the `service` module's `index.ts` (design.md D8), sharing `openTableBill`'s insert; verify with server tests that it needs an open day and refuses a table with an open bill with `table_has_bill`
- [x] 3.2 [backend] Add `seatReservation` with the seating window, the table choice, the bill's owner and the overlap rule on the chosen table, in one transaction (design.md D8); verify the "Guest arrives", "Seat a section booking", "Table from another section", "Booked table still occupied", "Day not open" and "Too early" scenarios, and that a refused seat leaves no bill
- [x] 3.3 [backend] Add the seatable-tables query (`GET /reservations/{id}/tables`, free tables of the right section first); verify a table with an open bill or an overlapping booking is left out
- [x] 3.4 [backend] Notify the bill's owner when someone else seats (`reservation_seated`); verify the "Front desk seats a waiter's table" scenario, and that front desk seating an unassigned table must name a waiter on shift
- [x] 3.5 [backend] Add the seat routes, the signals, `Idempotency-Key` and the `reservation.seated` audit entry (design.md D13, D14); verify a repeated seat with the same key opens one bill
- [ ] 3.6 [frontend] Add "Seat" on `/reservations`: straight to a free booked table, else the free-table picker, and the waiter question (design.md D16); verify the "Guest arrives" and "Seat a section booking" scenarios with Playwright
- [x] 3.7 [backend] Add `GET /reservations/waiters` for `lounge.reservation.seat`: the active waiters' id and name (design.md D8, amended); verify it lists exactly who seating accepts as `ownerId`, deactivated accounts are left out, and it follows the `lounge` flag

## 4. FEATURE-0504 · Ending: completed, left, cancelled and no-show (lounge-reservations)

Depends on: FEATURE-0501.

- [x] 4.1 [backend] Add `cancelReservation` with its note (design.md D10); verify the "Guest cancels" scenario and that a seated reservation cannot be cancelled
- [x] 4.2 [backend] Add `markNoShow`, allowed once the start has passed (design.md D10); verify the "Guest does not come" and "No-show before the start" scenarios with a fixed clock
- [x] 4.3 [backend] Add `lounge.endWithBill(ctx, tx, billId)` and call it from `billing` where the last part is paid, where a charge settles and where a bill is voided (design.md D9); verify the "Bill paid" scenario, that a void completes the reservation too, and that a bill with no reservation is unchanged
- [x] 4.4 [backend] Add `service.closeEmptyBill` and "Left without ordering" (design.md D9); verify the "Left without ordering" scenario, that a bill with a sent round is refused with `bill_has_rounds`, and that the day can close afterwards
- [x] 4.5 [backend] Add the routes, the signals (with `endWithBill`'s inside billing's transaction), `Idempotency-Key` and the `reservation.cancelled`, `reservation.no-show` and `reservation.left` audit entries (design.md D13, D14); verify each entry and a replayed cancel
- [x] 4.6 [frontend] Add "Close" (Cancelled or No-show) and "Left without ordering" on `/reservations` (design.md D16); verify the "Guest cancels" and "Guest does not come" scenarios with Playwright

## 5. FEATURE-0505 · The Reservations list and the table board (lounge-reservations)

Depends on: FEATURE-0501.

- [x] 5.1 [backend] Add `GET /reservations` with the Today, Coming up and Past views and the phone only for `lounge.reservation.contact` (design.md D11); verify the "Tonight's list" and "Waiter's list" scenarios and that Today keeps a seated reservation from before midnight
- [x] 5.2 [backend] Add the late flag to the list (design.md D10); verify the "Late guest" scenario's list half with a fixed clock
- [x] 5.3 [backend] Add `GET /reservations/upcoming` for the board (design.md D11); verify the "Table booked tonight" scenario, that a booking 4 hours ahead is not listed, and the section counts
- [x] 5.4 [backend] Check the `lounge` flag end to end (design.md D12): every lounge route refuses with `module-off` and the `lounge` topic is not granted while it is off; verify the "Lounge off" scenario's server half
- [x] 5.5 [frontend] Add `/reservations` (design.md D16): the chips with counts, the rows and badges, the waiter's default filter, live refresh on the `lounge` topic, and its navigation entries for front desk, waiters and admin's Oversight as the screen of `lounge.reservation.view`; verify the "Tonight's list" and "Waiter's list" scenarios with Playwright at phone and tablet width
- [x] 5.6 [frontend] Show "Reserved 20:00" with the guest and party on the board's tables, the late flag, and the section-header count, refreshed on `reservation.changed` (design.md D11, D16); verify the "Table booked tonight" and "Lounge off" scenarios with Playwright

## 6. FEATURE-0506 · Seat from the table board (lounge-reservations)

Depends on: FEATURE-0503, FEATURE-0505.

- [x] 6.1 [frontend] Offer "Seat {guest}" on a reserved table of the board, opening FEATURE-0503's seat dialog and then the new bill (design.md D16); verify the "Seat from the board" scenario with Playwright at phone width

## 7. FEATURE-0507 · Seed data

Depends on: FEATURE-0501.

- [x] 7.1 [backend] Extend `pnpm db:seed` with the demo reservations of design.md D17; verify a second run changes nothing, the reservations avoid the demo bills' tables, and it refuses to run in production

## 8. FEATURE-0508 · Finish and full check

Depends on: FEATURE-0502, FEATURE-0503, FEATURE-0504, FEATURE-0505, FEATURE-0506, FEATURE-0507.

- [x] 8.1 [shared] Correct ARCH-003 (the `lounge` module and `billing` calling it), ARCH-005 §2 (the lounge permissions), ARCH-006 §3 and §7 (the `lounge` area, `reservation.changed` and the audit actions) and ARCH-009 (§3.5, a Reservation state machine in §4, the new rules in §5) for what this epic built, and update `STATUS.md`
- [ ] 8.2 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` all green, and confirm every scenario in this change's spec has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-lounge-reservations` after review, so its specs move into `openspec/specs/`.
- Update the epic 5 status in `openspec/roadmap.md`.
