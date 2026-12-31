# Tasks

Built after EPIC-11 and EPIC-07, in the module layout of DEC-0044. FEATURE-0801 is the base. FEATURE-0802 to FEATURE-0806 and the seed (FEATURE-0812) then run as parallel backend lanes, each in its own files, so lanes meet only in one line each of the `index.ts` files:

| Lane | `packages/core/src/requests/` | `packages/api/src/modules/requests/` | `apps/web/src/server/api/requests/` | Reads outside `requests` (read-only) | Edits outside `requests` |
| --- | --- | --- | --- | --- | --- |
| 0802 request forms | `services/submit.ts`, `repositories/submit.ts` | `routes/public-forms.ts` (mounted by `public.ts`) | `submit.ts` | `RoomType`, `Room`, `Section`, `VenueSettings`, `User` and its role's grants (the notice's recipients) | none |
| 0803 queue and decline | `services/queue.ts`, `services/decline.ts`, `repositories/queue.ts` | `routes/queue.ts` | `queue.ts` | `RoomType`, `Section`, `Booking`, `Guest`, `Reservation`, `User`, `VenueSettings` | `inn`: a new `services/request-availability.ts` (and its repository file if it needs a query `inn`'s repositories lack), one line in `inn/index.ts`; `lounge`: the same two files and one line in `lounge/index.ts` (design.md D10) |
| 0804 confirm and link | `services/confirm.ts`, `repositories/confirm.ts` | `routes/confirm.ts` | `confirm.ts` | `Booking`, `Reservation` (the link checks) | `inn`: `services/bookings.ts` split into `createBookingIn` and `bookingRaceRefusal`, one line in `inn/index.ts`; `lounge`: `services/booking.ts` the same (`createReservationIn`, `reservationRaceRefusal`), one line in `lounge/index.ts` (design.md D11) |
| 0805 public reads and site settings | — | — | — | — | `menu`: `services/public-menu.ts`; `venue`: `services/public-reads.ts`, `repositories/public-reads.ts`; `inn`: `services/public-room-types.ts`; `settings`: `services/site.ts`, `repositories/site.ts`; one line each in those four `index.ts`; `packages/api/src/modules/settings/routes/site.ts`; `apps/web/src/server/api/settings/site.ts`; `apps/web/src/server/public-site.ts` (the cached reads, design.md D18) |
| 0806 table QR codes | — | — | — | — | `venue`: `services/qr-codes.ts`, `repositories/qr-codes.ts`, one line in `venue/index.ts`; `packages/api/src/modules/venue/routes/qr-codes.ts`; `apps/web/src/server/api/venue/qr-codes.ts` |
| 0812 seed | — | — | — | — | `apps/web/scripts/demo-requests.ts` (new), one line in `apps/web/scripts/seed-demo.mjs` |

The base leaves one `// FEATURE-08NN` comment line per lane in `packages/core/src/requests/index.ts` and in each other module's `index.ts` the table names (`inn`: 0803, 0804, 0805; `lounge`: 0803, 0804; `venue`: 0805, 0806; `menu` and `settings`: 0805), declares every lane's routes behind their permissions (each answering `unavailable` until its lane wires it; design.md D6's amendment), and has every wiring file export `undefined`. Each lane replaces its own lines. The deps signatures in `packages/api/src/modules/requests/deps.ts` (and the venue and settings entries for 0805 and 0806), the contracts in `requests.ts` and `site.ts`, the rate-limit budgets, the form token, `guestFlag` and the cache invalidation are the base's; changing one is a shared edit for the coordinator. `openapi.json` and the generated client are regenerated after the lanes merge. Each lane's frontend tasks build against `@waldo/contracts`; the screens are their own groups (FEATURE-0807 to FEATURE-0811), so no backend lane waits for a screen.

## 1. FEATURE-0801 · Schema, permissions, contracts and the modules

- [x] 1.1 [backend] Add the migration `public_site` of design.md D21 (the site facts on `VenueSettings` and their CHECK, the phone-limit CHECK, the `BookingRequest` CHECKs, the `(status, decidedAt)` index and the `booking_request` notification kind); verify with DB tests that each new CHECK refuses a bad row and accepts a good one (a phone with spaces, a lounge request with a room type, a confirmed room request with a reservation, a declined request with a booking, an open request with `decidedAt`), and that the existing demo seed still loads
- [x] 1.2 [backend] Add `requests.request.view`, `requests.request.handle` and `settings.site.manage` to `PERMISSIONS`, with the grants of design.md D8 in `SYSTEM_ROLES` and the migration `public_site_permissions`, and the `requests` realtime area granted by `requests.request.view` (design.md D15); verify with a unit test that front desk holds view and handle, only admin holds `settings.site.manage`, waiters and cashiers hold none, every `requests.*` permission is refused with `module-off` while the `requests` flag is off, and `topicsFor` grants `requests` to front desk only while the flag is on
- [x] 1.3 [backend] Add the `requests.ts` and `site.ts` contracts of design.md D14 and D20, the `request.changed` signal, the `booking_request` notification kind, the audit vocabulary of design.md D16 with the `requests` group in `AUDIT_ACTION_GROUPS`, and `{ kind: "site" }` in `CachedData`; regenerate the client; verify the contract tests and `pnpm api:contract:check` pass, that the public schemas give design.md D4's messages, that `0911 234 567`, `251911234567` and `+251 911 234 567` normalise to one phone (the "Phone written differently" scenario's parsing half), that each public read schema refuses an extra key, and that every audit action is still in exactly one group
- [x] 1.4 [backend] Create the `requests` module in `packages/core/src/requests/` (served as `@waldo/core/requests`), `packages/api/src/modules/requests/` (`deps.ts`, the staff routes in `index.ts` at the end of `MODULES` after `reporting`, and `public.ts`, mounted by `app.ts` on `/public`) and `apps/web/src/server/api/requests.ts`, with the lane files and slots above, the domain of design.md D1 (`normalisePhone`, the transitions of D2, `datePassed` of D3, `roomPrefill` and `reservationPrefill` of D9, the verdict types of D10, the notification title of D15, the cursor codec of D9 and the token-age rules of D5), `services/shared.ts` (the permission constants, the refusals of D14, the signal, audit, notify and dismiss helpers) and `repositories/shared.ts` (`lockRequest`, the conditional `decide` update, `holdersOf`); verify the domain with unit tests (a room request for today is not "Date passed" and for yesterday is; a lounge request is "Date passed" from its start; "Abebe Kebede Tola" prefills the surname "Tola"; the titles of the "New request reaches front desk" scenario; a cursor of the other view is refused; 2.9 seconds is too fast and 2 hours 1 second too old), and that `pnpm lint:depcruise` and `pnpm lint:layers` pass
- [x] 1.5 [backend] Add the app's shared pieces: the `request-form` and `request-token` budgets in `apps/web/src/server/rate-limit.ts` (design.md D5), the form token's issue and verify in `apps/web/src/server/form-token.ts` with the `public-form:` key, `guestFlags()` and `ApiDeps.guestFlag` (design.md D7), and the `menu` and `site` tags expired with `{ expire: 0 }` from `appCache.invalidate` in `apps/web/src/server/cache.ts`, the menu's after the Redis generation is bumped, in place of the realtime collector's call (design.md D18); verify with unit tests that a forged or reshaped token is refused, that a flag with a role target answers its default for a guest, and with a server test that a menu write bumps the generation before it expires the tag
- [x] 1.6 [backend] Add the slots in the other modules (the `index.ts` lines, the empty `venue/routes/qr-codes.ts`, mounted before `venue.ts`'s routes, and `settings/routes/site.ts`, and their wiring files) and check the route rule of design.md D8: every new staff route lists its permissions in `middleware` before `idempotent`; verify with API tests over the empty routers that a waiter gets 403 for `GET /requests?view=bogus` and for `POST /requests/{id}/booking` with an empty body (the "Waiter opens the requests" scenario), that a guest gets 403 `module-off` for an empty `POST /api/public/requests/room` while `requests` is off and 429 once over the address budget, whatever the body, and that the routes answer `unavailable` while their slot is `undefined`
- [x] 1.7 [frontend] Declare `/requests` on `requests.request.view` (front desk's navigation and admin's Oversight) and `/admin/site` on `settings.site.manage` (Business setup) with placeholder pages and their `STAFF_SCREENS` entries, add `/requests` to the proxy's matcher, and move the starter page into an `app/(public)/` group with an empty public layout (design.md D22); verify with a UI test that front desk's navigation has Requests, a waiter's has neither screen, and with `requests` off Requests is hidden

## 2. FEATURE-0802 · Request forms (booking-requests)

Depends on: FEATURE-0801.

- [x] 2.1 [backend] Add the room and lounge submit use cases with the validation of design.md D3 and D4, the room types and sections checked against the database; verify with a fixed clock in the venue's time zone the "Check-out before check-in", "Too many guests for the room", "Phone number not valid", "No preferred room type", "Date in the past", "Time already passed" and "Party too large" scenarios, and the "Request sent" and "Lounge request holds no table" scenarios (the inn's availability and a waiter's booking are unchanged by a request)
- [x] 2.2 [backend] Add the per-phone limit under its advisory lock (design.md D5); verify the "Sixth request" and "Phone written differently" scenarios, that two sixth requests sent at once save none, that the window is the 24 hours before now, that `retryAfter` counts to the oldest request's 24 hours, and the message with and without a site phone
- [x] 2.3 [backend] Add the form token's age and the hidden field (design.md D5); verify the "Hidden field filled", "Form sent too fast" and "Old form" scenarios, that a silent drop writes no row, no signal and no notification, and that it does not count towards the phone limit
- [x] 2.4 [backend] Add `GET /api/public/requests/token`, `POST /api/public/requests/room` and `POST /api/public/requests/lounge` with design.md D6's middleware order and `Idempotency-Key`; verify the "Too many from one connection" scenario with Redis off and on, the "Requests switched off" and "Inn switched off on the site" scenarios' server half, that a replayed key saves one request, and that the answer carries no id
- [x] 2.5 [backend] Add the `request.changed` signal and the `booking_request` notification on receipt (design.md D15); verify the "New request reaches front desk" scenario (the title, the link, admin and front desk notified, a deactivated front desk account not), and the signal on `requests`

## 3. FEATURE-0803 · The request queue and decline (booking-requests)

Depends on: FEATURE-0801.

- [x] 3.1 [backend] Add the queue and one request with the views, order, paging, counts and prefill of design.md D9; verify the "Oldest first" and "Long queue" scenarios (120 open requests, three pages, none twice, none missed when several share one `createdAt`), that decided views list the newest decision first with who and when, that a foreign cursor is 422 on `cursor`, and the prefill of a room and a lounge request
- [x] 3.2 [backend] Add `inn.requestRoomAvailability` and `lounge.requestTableAvailability` and the verdicts of design.md D10; verify the "No room free", "Table free" and "Date passed" scenarios, that an out-of-order room lowers the free count, that a section booking takes a table of its section, and that with no room type the best type that takes the party decides
- [x] 3.3 [backend] Add decline with its audit entry, signal and the dismissal of the request's notifications (design.md D13, D15, D16); verify the "Decline without reason", "Decline a request" and "Decided request" scenarios, and the "Request decided elsewhere" scenario for a decline
- [x] 3.4 [backend] Add `GET /requests`, `GET /requests/{id}` and `POST /requests/{id}/decline` (design.md D8, D9, D13); verify the "Waiter opens the requests" scenario, that each answers 403 `module-off` while `requests` is off, an unknown id is `not_found`, and a replayed decline answers its first result

## 4. FEATURE-0804 · Confirm and link (booking-requests)

Depends on: FEATURE-0801.

- [x] 4.1 [backend] Split `inn`'s `createBooking` into `createBookingIn(ctx, tx, input)` and `bookingRaceRefusal`, and `lounge`'s `createReservation` into `createReservationIn` and `reservationRaceRefusal`, exported from their `index.ts` (design.md D11); verify that every existing inn and lounge test passes unchanged and that a refused `createBookingIn` inside a caller's transaction writes nothing
- [x] 4.2 [backend] Add confirm by saving the booking or reservation in the request's transaction (design.md D11); verify the "Confirm a room request", "Confirm a lounge request" and "Booking refused" scenarios, that an `over_capacity` warning passes through and the resend with the confirmation confirms, that a lost exclusion race answers `room_booked` or `overlap` with the request still open, and `wrong_kind`
- [x] 4.3 [backend] Add confirm by linking (design.md D12); verify the "Link a booking made by hand" and "Booking already linked" scenarios, `not_live` for a cancelled booking and a completed reservation, and `validation` on an unknown id
- [x] 4.4 [backend] Add `POST /requests/{id}/booking` and `POST /requests/{id}/reservation` with both permissions in middleware, `Idempotency-Key`, the audit entry, the signals and the dismissal (design.md D8, D15, D16); verify the "Two staff confirm at once", "Confirm without the inn" and "Request decided elsewhere" scenarios, and that a confirmation writes `booking-request.confirmed` beside `booking.created`

## 5. FEATURE-0805 · Public reads and site settings (public-site)

Depends on: FEATURE-0801.

- [x] 5.1 [backend] Add `menu.publicMenu` over `menuCache` (design.md D18, D20); verify the "Hidden item" scenario's server half, that a sold-out item is listed and marked, and that the answer parses with the strict schema and has no `station`
- [x] 5.2 [backend] Add `venue.publicTable`, `venue.publicSections` and `inn.publicRoomTypes` (design.md D19, D4); verify that a removed table's code and a code never issued both answer `null` (the "Removed table" scenario's server half), that removed sections are left out, and that a room type with no live room is left out
- [x] 5.3 [backend] Add `GET` and `PATCH /settings/site` (design.md D17); verify the "Admin changes the opening hours" scenario's server half (version-checked, audited as `settings.site-changed`, `{ kind: "site" }` cleared after commit), the "Front desk edits the site" scenario, and the length and `https://` refusals
- [x] 5.4 [backend] Add the cached reads of design.md D18 in `apps/web/src/server/public-site.ts` (the menu, the site facts, the room types and the sections); verify with a server test, Redis off and on, that a sold-out write followed by a read gives the new menu (the "Item sold out" scenario's server half) and a site edit followed by a read the new hours

## 6. FEATURE-0806 · Table QR codes (public-site)

Depends on: FEATURE-0801.

- [x] 6.1 [backend] Add `POST /venue/tables/{id}/qr-code` (design.md D19); verify the "Old QR after replacement" scenario's server half (the old code's call is 404, the new code's is answered), the "Waiter replaces a code" and "Call with a made-up code" scenarios, the version check, a removed table as `not_found`, the audit entry without the code, and `venue.changed`
- [x] 6.2 [backend] Add `GET /venue/tables/qr-codes` (design.md D19); verify the links' origin and order, that only `venue.table.manage` reads it, and the "Code not from the label" scenario

## 7. FEATURE-0807 · The public layout and home page (public-site)

Depends on: FEATURE-0805.

- [x] 7.1 [frontend] Build the public layout and `/` with `apps/web/src/content/site.ts`, the placeholder photos in `apps/web/public/site/` and the build warning for placeholders (design.md D17, D22); verify the "Visitor opens the site", "Room rates on the home page", "Details not filled in yet" and "Staff arrives at work" scenarios with Playwright at 375 px and at desktop width, and that with `inn` off the room link is gone (the "Inn switched off on the site" scenario's page half)

## 8. FEATURE-0808 · The public menu and the table page (public-site)

Depends on: FEATURE-0805, FEATURE-0806.

- [x] 8.1 [frontend] Build `/menu` (design.md D22); verify the "Item sold out", "Price change", "Plain menu page" and "Public menu page" scenarios with Playwright, marking Kitfo sold out through the staff API and reloading
- [x] 8.2 [frontend] Build `/t/[qrCode]` with "Call waiter" (design.md D19, D22); verify the "Guest calls from the QR page" scenario with Playwright across two browsers (the call shows in the waiter's calls list), and the "Guest presses twice", "Old QR after replacement", "Removed table" and "Table page shows no staff data" scenarios

## 9. FEATURE-0809 · The request forms (booking-requests)

Depends on: FEATURE-0802, FEATURE-0805.

- [x] 9.1 [frontend] Build `/request/room` and `/request/lounge` with the token, the hidden field, one `Idempotency-Key` per filled form and the errors under their fields (design.md D4, D5, D22); verify the "Request sent", "Check-out before check-in", "Date in the past" and "Sixth request" scenarios with Playwright, and the "Requests switched off" scenario's page half

## 10. FEATURE-0810 · The requests screen (booking-requests)

Depends on: FEATURE-0803, FEATURE-0804, FEATURE-0609, FEATURE-0502 (2.8).

- [x] 10.1 [frontend] Build `/requests`: the chips, the cards with availability, "Load more" and live updates on the `requests` topic (design.md D15, D22); verify the "Oldest first" and "Date passed" scenarios, and the "Queue updates live" scenario with Playwright across two browsers (a request sent from the public form shows within 5 seconds), at 768 px and 375 px
- [ ] 10.2 [frontend] Add "Make booking" and "Make reservation" with EPIC-06's and EPIC-05's forms pre-filled, "Link a booking already made" and the decline sheet with its preset reasons (design.md D11 to D13, D22); verify the "Confirm a room request", "Confirm a lounge request", "Booking refused", "Link a booking made by hand", "Decline without reason" and "Request decided elsewhere" scenarios with Playwright

## 11. FEATURE-0811 · Guest page settings and QR codes (public-site)

Depends on: FEATURE-0805, FEATURE-0806, FEATURE-0208 (8.2).

- [x] 11.1 [frontend] Build `/admin/site` (design.md D17, D22): the facts, the requests per phone, the facts still unset, "See the guest page" and the link to the `requests` flag; verify the "Admin changes the opening hours" scenario with Playwright (saved in one browser, the home page shows it on reload)
- [ ] 11.2 [frontend] Add "QR code", "Print all codes" and "Replace code" with its confirmation to `/admin/tables` (design.md D19, D22); verify the "Print a table's QR code" scenario (each printed code's link is its table's page) and the "Old QR after replacement" scenario end to end with Playwright

## 12. FEATURE-0812 · Demo seed

Depends on: FEATURE-0801.

- [x] 12.1 [backend] Add the demo site facts and requests of design.md D23 in `apps/web/scripts/demo-requests.ts`, after the lounge and inn steps; verify on a fresh database that every CHECK of design.md D21 holds, the open, confirmed and declined requests and the four notifications exist, the other seeds' rows are what they were without it (bookings, reservations, bills, notifications), a set site fact is not overwritten, a missing linked booking skips its request, a second run changes nothing, and it refuses to run in production

## 13. FEATURE-0813 · Finish and full check

Depends on: FEATURE-0802, FEATURE-0803, FEATURE-0804, FEATURE-0805, FEATURE-0806, FEATURE-0807, FEATURE-0808, FEATURE-0809, FEATURE-0810, FEATURE-0811, FEATURE-0812.

- [ ] 13.1 [shared] Correct ARCH-003 (the `requests` module and the public reads of each module), ARCH-004 §2 and §3 (the public routes mounted from the `requests` module, `/requests`, `/settings/site`, the QR routes), ARCH-005 §2 (the three permissions, flags for guests), ARCH-006 §3, §4 and §7 (the `requests` area and `request.changed`; the new budgets, the `menu` and `site` tags expired from `appCache`; the audit actions), ARCH-007 (the public routes, `/requests`, `/admin/site`) and ARCH-009 §3.5 (the `BookingRequest` rules and the site facts) for what this epic built; record under EPIC-02/D5 an amendment for the menu tag's `{ expire: 0 }` and its new place (design.md D18); describe the public pages, the content placeholders and the demo requests in `docs/local-development.md`; and update `STATUS.md`
- [ ] 13.2 [shared] Run `pnpm lint`, `pnpm lint:depcruise`, `pnpm typecheck`, `pnpm test` (at concurrency 1, with Redis off and on) and `pnpm test:e2e` all green, and confirm every scenario in this change's specs has a matching test

## Workflow follow-up

- Archive the change with `openspec archive add-public-site` after review, so its specs move into `openspec/specs/`.
- Update the epic 8 status in `openspec/roadmap.md`.
