# Design

## Context

- This epic gives guests the public site and turns their requests into staff work. It reads the menu of EPIC-02 (the orderable menu, EPIC-02/D5, cached in Redis when it is on, ARCH-006 §4), the tables and their random `qrCode` (EPIC-02/D7), the guest call of EPIC-03 (`POST /api/public/tables/{qrCode}/call`, limited per IP, EPIC-03/D7), and writes bookings and reservations through EPIC-06's and EPIC-05's create rules (EPIC-06/D7, D8; EPIC-05/D3 to D6).
- Product rules are decided: a request is not a booking and holds nothing (DEC-0006), so no deposit is modelled (Q-11 keeps its proposed answer); each table has its own replaceable QR code (DEC-0012), and guests never pick a table from a list (DEC-0031's table of v4 behaviours not followed). Q-06 (an SMS on confirm or decline) is open; this design uses its proposed default, no SMS (Open Questions).
- What exists: `BookingRequest` (`RequestKind`, `RequestStatus` `open | confirmed | declined`) is in `lounge.prisma` with the CHECKs `booking_request_shape` and `booking_request_decline_reason`, the unique `bookingId` and `reservationId`, and indexes `(status, createdAt)` and `(phone, createdAt)` (ARCH-009 §3.5). `VenueSettings.publicRequestsPerPhoneDay` is 5. `requests` is a switchable module behind the `requests` flag, default `true` (ARCH-003, ARCH-005 §2; `MODULES`, `FEATURE_FLAGS`), with no permission, no core module and no API module yet. `/api/public` is its own Hono app outside the staff guard and the `/api/v1` document (ARCH-004 §3), with one route and one budget (`guest-call`, 10 a minute per IP, `apps/web/src/server/rate-limit.ts`). Venue has no route that replaces a table's code: EPIC-02/D7 left "replace code" and printing to this epic. `apps/web/src/app/page.tsx` is still the placeholder, and ARCH-007 already names the `(public)` routes.
- Screens follow the v4 prototype (DEC-0031): its guest page (`guestV`) for the public site, without its table picker (DEC-0012); its online requests list on the front desk (`webV`: "Decline", "Make booking", "Make reservation"); and its "Guest page" card in admin's settings (name, headline, address, opening hours, phone, "Online requests: on").
- Built after EPIC-11, in its layout (DEC-0044), and after EPIC-07, since epics land in order. EPIC-05's and EPIC-06's lanes departed from their designs where the plan left a gap (their amendments): a permission checked after the body was read (EPIC-06/D19's second amendment), conflict and validation messages left unnamed (EPIC-06/D7, D8, D17), list order and cursors (EPIC-06/D21), "today" (EPIC-05/D11, EPIC-06/D3) and a seed's rows (EPIC-06/D27). This design settles each up front: permissions in middleware before the body (D8), every message and refusal named (D4, D5, D14), paging (D9), dates (D3), the seed (D23), and every signal and audit entry (D15, D16).

## Goals / Non-Goals

**Goals:**
- A public site in the Next.js app: the home page, the live menu, the table page with "Call waiter", and the two request forms, none of which shows staff or guest data.
- The `requests` module: guests send room and lounge requests through `/api/public`, limited per address and per phone without a CAPTCHA service; front desk sees them live, confirms one by saving its booking or reservation in the same transaction, links one made by hand, or declines it with a reason.
- Table QR codes that admin can print and replace.
- Site facts (headline, address, hours, phone) that admin edits, and copy and photos that Flamingo supplies.

**Non-Goals:**
- Instant online booking, deposits and online payment for requests (DEC-0006; Q-11).
- SMS or email to the guest when a request is decided (Q-06): front desk phones them.
- A content management system, several languages, a blog or events pages.
- Ordering from the table page: guests see the menu and call a waiter (DEC-0012; `customer-calls`).
- Guests changing or cancelling a request online, and an account for guests.
- Analytics and tracking scripts on the public pages.

## Decisions

### D1. Modules and layout
- **`requests`** owns `BookingRequest` (ARCH-003), laid out as DEC-0044 sets: `packages/core/src/requests/` with `domain/`, `services/`, `repositories/` and `index.ts`, served as `@waldo/core/requests`; `packages/api/src/modules/requests/` with `deps.ts`, `index.ts` (the staff routes, under `/api/v1/requests`) and `public.ts` (the guest routes); and `apps/web/src/server/api/requests.ts` with one wiring file per lane in `apps/web/src/server/api/requests/`, so parallel lanes edit no shared file (as EPIC-06/D1). `requests` goes at the end of `MODULES` in `packages/api/src/app.ts`, after EPIC-07's `reporting`, so the OpenAPI document keeps its order (ARCH-004 §3.1).
- **The guest routes are in `/api/public`.** `app.ts` mounts `requestsPublicRoutes(deps)` from the module's `public.ts` on `/public`, beside `platform/public.ts`'s call route. They stay outside the staff guard and outside `/api/v1`'s document and generated client: they are declared with `createRoute` and `@waldo/contracts` schemas like the call, and the public pages call them with `fetch` and parse the answer with the same schemas (D6).
- **Public reads stay with their rows' owners** and need no API route, because the public pages are Server Components that call core directly (ARCH-004 §2): `menu` gains `publicMenu` (D18), `venue` gains `publicTable` and `publicSections` (D19, D4) and the QR replacement (D19), `inn` gains `publicRoomTypes` (D4), and `settings` gains the site settings (D17). None checks a permission, because a guest has no actor; each answers only a `public*` contract (D20).
- **Who calls whom.** `requests` calls `inn` (`createBookingIn`, `bookingRaceRefusal`, `requestRoomAvailability`), `lounge` (`createReservationIn`, `reservationRaceRefusal`, `requestTableAvailability`), `venue` and `settings` (reads) and `staff` (`notifier`) through their `index.ts`. No module imports `requests`, so there is no cycle.
- **Lock order** for confirming (D11, D12): the request row first, `FOR UPDATE`, then the other module's own order (EPIC-06/D1, EPIC-05/D3).
- `domain/` holds: `normalisePhone` (D4), the request transitions (D2), `datePassed(request, now, timezone)` (D3), `roomPrefill` and `reservationPrefill` (D9), the availability verdicts (D10), the notification title (D15), the cursor codec (D9) and the form-token age rules (D5).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109):* `normalisePhone` lives in `@waldo/contracts`, so the browser's schema normalises a phone the same way; `@waldo/core/requests` re-exports it. `bookingLabel` and `reservationLabel` are in the requests domain (`domain/view.ts`), and `toRequestView` with `REQUEST_VIEW_SELECT` gives 0803 and 0804 one row shape. `holdersOf` is repeated in `requests/repositories/shared.ts`, because a module's repositories are private (DEC-0044). The API module also has `open.ts` (`requestsOpen`, the flag check), which `public.ts` re-exports, to avoid an import cycle.
- *2026-12-29, FEATURE-0803 (PR #114), FEATURE-0804 (PR #115), FEATURE-0805 (PR #112):* the other modules export, besides what this decision names: `inn.requestRoomAvailability` and `lounge.requestTableAvailability` (D10); `inn.createBookingIn`, `inn.bookingRaceRefusal`, `lounge.createReservationIn` and `lounge.reservationRaceRefusal` (D11), with `createBooking` and `createReservation` now `withTx` over them; `menu.publicMenu`, `venue.publicTable`, `venue.publicSections`, `inn.publicRoomTypes` and `settings.publicSiteSettings`, a guest read of the five site facts (D18).

### D2. The request and its states
```text
open ──confirm: booking or reservation saved, or linked──▶ confirmed
  └───decline (reason)───────────────────────────────────▶ declined
```
- A request is a kind (`room` or `lounge`), a guest name, a phone (normalised, D4), a party size, a note, and the kind's fields: check-in and check-out dates and an optional room type, or `startsAt` and an optional section. It holds no room or table (DEC-0006; spec "Request sent", "Lounge request holds no table").
- `confirmed` and `declined` are final. A confirmed request points at exactly one booking (room) or reservation (lounge); a later cancel or no-show of that booking changes the booking, not the request, and the request's view shows the booking's status.
- Every transition is a conditional update on `status = 'open'` and `version` (DEC-0020), setting `decidedById` and `decidedAt`, so two staff deciding one request give one change; the second gets `record_changed`, or `not_open` when it was already decided (D14; spec "Two staff confirm at once").
- **No `expired` state.** A request whose date has passed stays `open`, flagged "Date passed" in the queue (D3, D10), until front desk declines it (Open Questions).

### D3. Dates: "today", the window and "Date passed"
Dates are local dates in `VenueSettings.timezone`; `today` is the local calendar date of `ctx.clock.now()`.

| Rule | Holds when |
| --- | --- |
| A room request may start | `today <= checkInDate <= today + 365 days` |
| A room request's length | `checkInDate < checkOutDate`, at most 60 nights (EPIC-06/D8's limits) |
| A lounge request's date | `today <= date <= today + 90 days` |
| A lounge request's start | `startsAt = zonedInstant(date, time, timezone)` (`lounge`'s helper) and `startsAt > now` |
| Date passed (room) | `checkInDate < today` |
| Date passed (lounge) | `startsAt <= now` |

- A room request for tonight sent at 01:00 has `checkInDate = today`, the new calendar date; the inn's own rule (a booking may start on `currentNight`, EPIC-06/D3) still lets front desk book the night in progress when they confirm.
- The 24 hours of the phone limit (D5) are the 24 hours before `now`, not a calendar day.

### D4. The public forms and their validation
`@waldo/contracts`' `requests.ts` holds `publicRoomRequestSchema` and `publicLoungeRequestSchema`, written to the guest ("your"), not to staff. Every refusal is `validation` (422) on the field, with these messages; the browser runs the same schema first, so the server's answer and the form's agree:

| Field | Rule | Message |
| --- | --- | --- |
| `guestName` | trimmed, 1 to 100 characters | "Enter your name" / "Your name can be at most 100 characters" |
| `phone` | an Ethiopian mobile number or an international one (as `reservationPhoneSchema`), stored as `+` and digits: `0911 234 567`, `251911234567` and `+251 911 234 567` are all `+251911234567` (`normalisePhone`) | "Enter your phone number, such as 0911 234 567 or +44 7700 900123" |
| `checkInDate` | a real `YYYY-MM-DD`, D3 | "Choose your check-in date" / "Check-in cannot be in the past" / "We take requests up to a year ahead. Please call us for later dates" |
| `checkOutDate` | a real date, D3 | "Choose your check-out date" / "Check-out must be after check-in" (spec "Check-out before check-in") / "For more than 60 nights, please call us" |
| `guests` (room) | a whole number from 1; at most the chosen type's `maxGuests`, or with no type the largest type's | "Enter the number of guests" / "A Deluxe room takes at most 3 guests" (spec "Too many guests for the room") / "Our rooms take at most 4 guests. Please call us for a group" |
| `roomTypeId` | optional ("No preference"); a type with at least one live room (`publicRoomTypes`) | "Choose a room type from the list" |
| `date` (lounge) | a real date, D3 | "Choose a date" / "Choose today or a later date" (spec "Date in the past") / "We take table requests up to 90 days ahead" |
| `time` (lounge) | `HH:MM`, D3 | "Choose a time, such as 20:00" / "Choose a time later than now" (spec "Time already passed") |
| `partySize` (lounge) | a whole number from 1 to 100 (EPIC-05/D3) | "Enter the number of guests" / "For more than 100 guests, please call us" |
| `sectionId` (lounge) | optional ("Any area"); a live section (`publicSections`) | "Choose an area from the list" |
| `note` | optional, trimmed, at most 500 characters | "Keep the note under 500 characters" |
| `formToken` | D5 | "This form has expired. Reload the page and send it again." |

- The room types and sections are checked against the database in the use case, not only by the schema, so a type removed after the page loaded is refused with the same message.
- On success both answer 201 `{ message: "Request received. We will call you to confirm." }` (spec "Request sent"), and the form shows it in place of the fields.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109), FEATURE-0802 (PR #113):* the room schema caps guests at 20 and refuses more with `roomsTooSmall`. A room type is bookable when it has a room that is not removed (out of order still counts), and a section when it is not removed, the same as 0805's `publicRoomTypes` and `publicSections`; with "No preference" the guests are held to the largest bookable type's `maxGuests`, or only to 20 when there is none. The form token and the hidden field are checked before the dates, the room type and the section, so a bot learns nothing from them; every wrong field comes in one `validation`, whose message is the first field's.

### D5. Spam protection without a CAPTCHA
Five layers, checked in this order; each is cheap and none sends a guest's data anywhere else:

1. **Per address** (middleware, before the body is read): the budgets in `apps/web/src/server/rate-limit.ts`, through `deps.rateLimit` and the `ratelimit:public:{bucket}:{ip}` keys in Redis when `REDIS_ENABLED=true`, else an in-process window per instance (ARCH-006 §4; DEC-0037):

| Bucket | Budget | Used by |
| --- | --- | --- |
| `guest-call` (exists) | 10 a minute | `POST /tables/{qrCode}/call` |
| `request-token` (new) | 60 an hour | `GET /requests/token` |
| `request-form` (new) | 10 an hour | `POST /requests/room`, `POST /requests/lounge` |

   Over budget: 429 `rate_limited`, `Retry-After`, "Too many requests from this connection. Please try again later or call Flamingo." (spec "Too many from one connection").
2. **The `requests` flag**, also in middleware (D7).
3. **A form token.** The form fetches `GET /api/public/requests/token` when it mounts and sends `formToken` with the request: `{issuedAt}.{mac}`, where `mac` is base64url HMAC-SHA256 of `issuedAt` (milliseconds) under a key derived from `BETTER_AUTH_SECRET` with the label `public-form:`, as the SSE tokens are signed (ARCH-006 §3). The route verifies it and passes its age to the use case. A missing, malformed or forged token, or one older than 2 hours, is `validation` on `formToken` (D4). One younger than 3 seconds is treated as a bot (layer 4).
4. **A hidden field.** The form has a `website` field that people never see (off screen, `tabindex="-1"`, `autocomplete="off"`, `aria-hidden`). When it is not empty, or the token is younger than 3 seconds, the answer is the same 201 and message, and nothing is saved, signalled or counted (spec "Hidden field filled", "Form sent too fast").
5. **Per phone** (spec "Sixth request"): in the request's transaction, `pg_advisory_xact_lock(hashtext('flamingo:request-phone:' || phone))`, then the count of `BookingRequest` rows with that normalised phone created in the 24 hours before `now`, of any kind and status, on the `(phone, createdAt)` index. At `VenueSettings.publicRequestsPerPhoneDay` (5) or more the request is refused with 429 `rate_limited`, `details.reason = "phone_limit"`, `details.retryAfter` (seconds until the oldest of them is 24 hours old) and `Retry-After`, and the message "You have sent 5 requests in 24 hours. Please call Flamingo on {sitePhone} instead.", or "… Please call Flamingo instead." when no phone is set (D17). Postgres is the only store for it, so it holds with and without Redis and across instances; the lock makes two requests sent at once count one after the other (spec "Phone written differently", since the phone is normalised first).

Submits also accept an `Idempotency-Key` with the caller `ip:{address}`, as the call does (DEC-0038): the form sends one key per filled form, so a retry over weak Wi-Fi sends one request.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0802 (PR #113):* the phone window counts requests with `createdAt` after now − 24 h, and `createdAt` is written from `ctx.clock`, so a request exactly 24 hours old no longer counts. The lock is `pg_advisory_xact_lock(hashtext('flamingo:request-phone:' || phone))`; the 429 carries `details: { reason: "phone_limit", retryAfter }` in seconds to the oldest request's 24 hours, and the route sets `Retry-After` from it.
- *2026-12-31, FEATURE-0809:* the form never shows "This form has expired. Reload the page and send it again.", because a reload would lose what the guest typed: a token that is about to expire, or that the server refuses, is replaced and the request sent again. The form holds a request back until its token is 3 seconds old, so a guest whose browser fills the fields at once is not taken for a bot. "One key per filled form" covers the token too, since the server compares the whole body: the same request tried again after no answer keeps its token and its key, and anything changed, the token included, has a new key.

### D6. The public API routes
All under `/api/public` (D1), tag `public`, answering the `{ data }` and `{ error }` envelopes of `/api/v1`:

| Route | Middleware, in order | Answers |
| --- | --- | --- |
| `GET /requests/token` | `rateLimited("request-token")`, `requestsOpen` | 200 `{ token }` |
| `POST /requests/room` | `rateLimited("request-form")`, `requestsOpen("inn")`, `idempotent` | 201 `{ message }`; 422 (D4); 429 (D5); 403 (D7) |
| `POST /requests/lounge` | `rateLimited("request-form")`, `requestsOpen("lounge")`, `idempotent` | as above |
| `POST /tables/{qrCode}/call` (exists) | unchanged | unchanged (EPIC-03/D7) |

- The body is read only after every middleware has passed, so a guest over a limit or with requests closed gets 429 or 403 whatever they sent.
- The answers carry nothing about the stored request: no id, no reference, no availability, so the routes cannot be used to read the queue or probe for free rooms.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109):* the base declared every route, as EPIC-07's did, each answering `unavailable` until its lane wired it; `GET /api/public/requests/token` is served by the base's `guest` group (`RequestsGuestDeps`), which issues the token, reads its age and gives the closed message, so the route passes `{ tokenAgeMs }` and the use case decides what the age means (`formTokenVerdict`). `rateLimited` moved from `platform/public.ts` to `middleware/rate-limit.ts`, with a `message`, so the forms answer D5's text.

### D7. Flags on the public site
- A guest has no user and no role, so a flag answers its own on/off and default (ARCH-006 §9's evaluation with no targets). `guestFlags()` in `apps/web/src/server/feature-flags.ts` evaluates `requests`, `inn` and `lounge` that way for the pages, and `ApiDeps` gains `guestFlag(key)`, built on it, for the `requestsOpen` middleware of `packages/api/src/modules/requests/public.ts`.
- The room form needs `requests` and `inn` on, the lounge form `requests` and `lounge`. While one is off, its links are left out of the site, its page says "Online requests are closed. Please call Flamingo on {sitePhone}." and its route answers 403 `forbidden` with `details.reason = "module-off"` and that message (spec "Requests switched off", "Inn switched off on the site").
- The home page, the menu and the table page do not depend on any switchable flag.
- Staff are checked as everywhere else: with `requests` off for an actor, every `requests.*` permission is refused with `module-off`, `/requests` is hidden and the `requests` topic is not granted (ARCH-005 §2).

### D8. Permissions
Permissions in DEC-0028's form; the migration `public_site_permissions` grants them (a test compares the rows with `SYSTEM_ROLES`); admin holds all through `*`:

| Permission | Roles | Allows |
| --- | --- | --- |
| `requests.request.view` (new) | front_desk | The queue and one request (D9), the `requests` topic (D15); the screen `/requests`, declared with a placeholder by the base (FEATURE-0801) and built by FEATURE-0810 |
| `requests.request.handle` (new) | front_desk | Confirm, link and decline (D11 to D13); the new-request notification (D15) |
| `settings.site.manage` (new) | admin only, through `*` | The site settings (D17); the screen `/admin/site`, declared with a placeholder by the base and built by FEATURE-0811 |
| `venue.table.manage` (exists) | admin | Replace a table's code (D19) |

- Confirming also needs the other module's own permission: `inn.booking.manage` for a room request and `lounge.reservation.book` for a lounge one, so the `inn` and `lounge` flags still decide (spec "Confirm without the inn").
- **Checked before the body is read.** Every staff route lists its permissions in its `middleware`, before `idempotent` and before zod reads the body or query: `/requests/{id}/booking` lists `requests.request.handle` and `inn.booking.manage`, `/requests/{id}/reservation` lists `requests.request.handle` and `lounge.reservation.book`. A waiter, or a switched-off module, gets 403 even for a bad body (spec "Waiter opens the requests"; the gap EPIC-06/D19's second amendment closed late). The use case checks the same permissions again (DEC-0017).

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109):* `settings.site.manage` is in the `settings` module, so no flag switches it off; admin holds it through `*`.

### D9. The request queue
- **`GET /requests?view=open|confirmed|declined&kind=room|lounge&cursor=`** (`requests.request.view`; `view` defaults to `open`, `kind` to both). Each entry is the request view: id, kind, status, guest name, phone (front desk calls the guest), party, note, the room fields (dates, nights, the type's id and name or `null`) or the lounge fields (local date and time, `startsAt`, the section's id and name or `null`), `createdAt`, `datePassed` (D3), `version`; for `open`, the availability of D10; for decided ones, who decided and when, the decline reason, and the linked booking or reservation as `{ id, status, label }` (`inn`'s booking label, `lounge`'s reservation label).
- **Order and paging:** `open` oldest first, by `createdAt` then `id` (spec "Oldest first"); `confirmed` and `declined` newest decision first, by `decidedAt` descending then `id` descending. 50 a page, with no other size. `nextCursor` is opaque (base64url of the view and the last row's sort key) or `null`; one this list did not give is `validation` on `cursor` (422), "This link to a page is no longer valid", as EPIC-06/D21's amendment did. The cursor carries no filter: the screen sends the same `view` and `kind` with it.
- The answer also has `counts`: the open requests by kind, unpaged, for the chips.
- **`GET /requests/{id}`** (`requests.request.view`): the same view, plus `prefill` for an open one: `roomPrefill` gives the inn's `CreateBooking` fields (the name, its last word as the surname, as EPIC-06/D8's form does, the phone, guests, dates, the type when one was chosen, the note); `reservationPrefill` gives the lounge's `CreateReservation` fields (name, phone, party, local date and time, `VenueSettings.reservationDefaultMinutes`, the section when one was chosen, the note). An unknown id is `not_found`, "No such request".
- Plain queries on `(status, createdAt)` and the new `(status, decidedAt)` index (D21).

### D10. Availability in the queue
Worked out when the queue is read, never stored, and only a hint (spec "No room free", "Table free"):

- **Room:** `inn.requestRoomAvailability(db, { from, to, roomTypeId?, guests })`, built on the inn's capacity and occupancy counts (EPIC-06/D7): for a type, the free count on each night of `[checkInDate, checkOutDate)`. With a type: `free` when every night has one free, else `not_available` with the full nights. With no type: `free` when one type that takes the party has a room free on every night, else `not_available`. The verdict carries `freeCount`, the smallest free count over the nights of the best type.
- **Lounge:** `lounge.requestTableAvailability(db, { startsAt, sectionId?, partySize })` over the window `[startsAt, startsAt + reservationDefaultMinutes)`: the live tables of the section (or every section) that seat the party and have no `booked` or `seated` reservation meeting the window (EPIC-05/D5), less the section bookings meeting it in that section (EPIC-05/D6). `free` when at least one is left, else `not_available`.
- **Date passed** wins over both: `date_passed` with no count (D3; spec "Date passed").
- The screen shows "Free", "Not available" and "Date passed". Confirming runs the real rules (D11), so a hint that went stale is caught there.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0803 (PR #114):* `requestTableAvailability` takes an optional `minutes`, so the queue reads the default length once per page. With no room type chosen, the best type is the one with the most rooms free on its fullest night, then the fewest full nights, then the name; when no type takes the party, or the chosen type no longer exists, the answer is `not_available` on every night. With a type chosen, the party is not checked against its `maxGuests` (the form already holds it to the type). In the lounge, each section's free tables that seat the party are reduced by its section bookings meeting the window, never below 0. Each open row's hint is worked out on its own, about 2 to 3 queries a row; batching per page is the next step if the queue grows.

### D11. Confirm by saving the booking or reservation
- **`POST /requests/{id}/booking { version, booking }`** (`requests.request.handle`, `inn.booking.manage`) for a room request, and **`POST /requests/{id}/reservation { version, reservation }`** (`requests.request.handle`, `lounge.reservation.book`) for a lounge one. `booking` is the inn's `CreateBooking` and `reservation` the lounge's `CreateReservation` (with its `confirmOverCapacity` and `confirmSectionFull`), as the screen's pre-filled form sends them (spec "Confirm a room request", "Confirm a lounge request").
- **In one transaction:** lock the request; refuse when it is not `open` (`not_open`, D14), when `version` differs (`record_changed`), or when its kind is the other one (`wrong_kind`); then `inn.createBookingIn(ctx, tx, booking)` or `lounge.createReservationIn(ctx, tx, reservation)`, the create use cases' bodies made callable inside a transaction (EPIC-06/D8, EPIC-05/D3), which check their permission, validation, availability and warnings exactly as `POST /inn/bookings` and `POST /reservations` do and write their own row, audit entry and signal; then the conditional update `open → confirmed` with `bookingId` or `reservationId`, `decidedById` and `decidedAt`; the audit entry (D16), the signal and the dismissal of the request's notifications (D15).
- **A refusal leaves the request open** (spec "Booking refused"): the inn's and lounge's refusals pass through unchanged (`no_room_free` with `details.nights`, `room_booked`, `overlap`, `over_capacity`, `section_full`, and their validation), and nothing is written, because the create bodies refuse before they insert. The screen shows them in the form, as the booking and reservation forms do, and resends with the confirmation for a warning.
- **A lost race** (`booking_room_no_overlap` or `reservation_no_overlap`, SQLSTATE `23P01`) aborts the transaction; the use case catches it outside and maps it with `inn.bookingRaceRefusal` or `lounge.reservationRaceRefusal`, the create use cases' own mapping, to the same `room_booked` or `overlap` answer.
- The answer is the request view with its booking or reservation. Accepts an `Idempotency-Key`; a replay answers the first result.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0804 (PR #115):* `reservationRaceRefusal(ctx, error, input)` works the window out again from `VenueSettings` after the transaction, instead of capturing it inside. If `decide` were ever refused after the lock, the use case throws, so the new booking or reservation rolls back, and answers `record_changed`.

### D12. Confirm by linking a booking made by hand
- Front desk may already have booked the guest on the phone. The same routes take `{ version, bookingId }` or `{ version, reservationId }` instead (spec "Link a booking made by hand").
- In one transaction: lock the request (as D11); lock the booking or reservation `FOR SHARE`; refuse an unknown id with `validation` on `bookingId` or `reservationId`, "No such booking" or "No such reservation"; one that is not live (a booking not `booked` or `checked_in`, a reservation not `booked` or `seated`) with `conflict`, `details.reason = "not_live"`; and one already linked to another request with `conflict`, `details.reason = "already_linked"` and `details.requestId`, backed by the unique `bookingId` and `reservationId` (spec "Booking already linked"). Then the same update, audit, signal and dismissal as D11.
- The guest's name and phone need not match: front desk decides. The link writes nothing on the booking or reservation.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0804 (PR #115):* the booking or reservation to link is read `FOR SHARE`. Two requests linked to one booking or reservation at once meet the unique `bookingId` or `reservationId`; the loser is answered `already_linked` with the winner's id, read after the rollback. That path has no test.

### D13. Decline
- **`POST /requests/{id}/decline { version, reason }`** (`requests.request.handle`): the reason is trimmed, 1 to 200 characters; blank is `validation` on `reason`, "Enter a reason for declining", longer is "Keep the reason under 200 characters" (spec "Decline without reason"; `booking_request_decline_reason`). The conditional update `open → declined` with `declineReason`, `decidedById` and `decidedAt`, then D15 and D16 (spec "Decline a request").
- The screen offers v4-style preset reasons ("No room free on those dates", "The lounge is full at that time", "We could not reach the guest", "The date has passed") and "Other"; the server takes any text.
- The reason is for staff; the guest hears the outcome by phone (Q-06). Accepts an `Idempotency-Key`.

### D14. Contracts, validation and refusals
- `@waldo/contracts` gains `requests.ts` (the two public schemas, the form-token answer, the received answer, the request view with its room and lounge parts, availability and prefill, the list query and answer, the confirm and link bodies, decline, and `REQUEST_CONFLICT_REASONS`) and `site.ts` (the site settings and their update, `publicMenuSchema`, `publicTableSchema`, `publicRoomTypeSchema`, `publicSectionSchema`, D20); the `request.changed` signal, the `requests` area, the `booking_request` notification kind and D16's vocabulary.
- Every staff refusal is named:

| Refusal | Answer |
| --- | --- |
| No permission, or `requests`, `inn` or `lounge` switched off | 403, the guard's reason (`not-granted`, `module-off`) |
| A bad `view`, `kind` or body field | `validation` on the field |
| A cursor this list did not give | `validation` on `cursor`, "This link to a page is no longer valid" |
| An unknown request id | `not_found`, "No such request" |
| The request already decided | 409 `conflict`, `details.reason = "not_open"`, `details.status` |
| The request changed since it was read | 409 `record_changed` |
| A room request sent to `/reservation`, or the other way round | 409 `conflict`, `details.reason = "wrong_kind"` |
| A linked booking or reservation that does not exist | `validation` on `bookingId` or `reservationId` |
| A linked one that has ended | 409 `conflict`, `details.reason = "not_live"` |
| A linked one already on another request | 409 `conflict`, `details.reason = "already_linked"`, `details.requestId` |
| The booking or reservation refused | the inn's or lounge's own answer, unchanged (D11) |
| A blank decline reason | `validation` on `reason` |

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0803 (PR #114), FEATURE-0804 (PR #115):* a staff 403 carries no `details.reason`; the guard's reason (`not-granted`, `module-off`) is on its decision and in the `auth.denied` entry, which is what the tests check, as `inn-off.test.ts` does.

### D15. Live signals and notifications
| Action | Signal and topics |
| --- | --- |
| A request received | `request.changed` on `requests`; the notification on each recipient's `user:{id}` |
| Confirmed by saving | `request.changed` on `requests`, plus the create use case's own (`booking.changed` on `frontdesk`, `housekeeping`, or `reservation.changed` on `lounge`, `floor`); the notifications' dismissals on `user:{id}` |
| Confirmed by linking, declined | `request.changed` on `requests`; the dismissals |
| A table's code replaced | `venue.changed` on `floor`, `cashier`, `bar`, `kitchen` (EPIC-02/D5's topics) |
| The site settings changed | none: the public pages are refreshed through their cache tag (D18) |

- `requests` is a new realtime area (`REALTIME_AREAS`), granted by `requests.request.view` (`REALTIME_AREA_ACCESS`), so front desk hears requests whatever `inn` and `lounge` say. `request.changed` is `{ type, id }` (DEC-0039). The queue refetches on it at most once every 3 seconds, the last signal always followed by a fetch, and on reconnect (`useLiveRefresh`, ARCH-007 §7) (spec "Queue updates live").
- **The notification** `booking_request` goes, in the request's transaction, to every active account holding `requests.request.handle`, admin included, as `holdersOf` counts them (EPIC-06/D20's amendment): "Room request: Abebe Kebede, 12–14 Jan, 2 guests" or "Table request: Saba Tesfaye, Sat 20 Jan 20:00, 6 guests", linking to `/requests/{id}`, entity type `booking-request` (spec "New request reaches front desk"). A guest has no actor, so it is sent with the guest context, as the call's is (EPIC-03/D7). Deciding the request dismisses every one of them through `notifier.dismiss({ entityType, entityId })` (spec "Request decided elsewhere").
- Idempotency (DEC-0038): the two submits, confirm, link and decline accept an `Idempotency-Key`; the queue is read only.

### D16. Audit
- Transactional entries (ARCH-006 §7), entity type `booking-request`: `booking-request.confirmed` (after `{ status, kind, bookingId | reservationId, how: "created" | "linked" }`; the booking's or reservation's own `booking.created` or `reservation.created` is written too when it is created) and `booking-request.declined` (after `{ status, reason }`). The guest's phone is kept in the request row, not copied into the entries.
- `venue.table-qr-replaced` (entity `table`; before and after `qrIssuedAt`, never the code itself, so the log cannot be used to rebuild a working link) and `settings.site-changed` (the fields before and after).
- **A received request is not audited:** the row records it with `createdAt`, as nights are not (EPIC-06/D24), and a guest has no actor. Silent drops (D5) are not recorded anywhere.
- EPIC-07's `AUDIT_ACTION_GROUPS` (EPIC-07/D13) gains a `requests` group for `booking-request.*`; `venue.table-qr-replaced` is in `menu` through `venue.*`, and `settings.site-changed` is put in `menu` too, beside the venue's setup, so every action is still in exactly one group.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109), FEATURE-0803 (PR #114), FEATURE-0804 (PR #115):* the `requests` group is the last of `AUDIT_ACTION_GROUPS`; `venue.table-qr-replaced` and `settings.site-changed` are in `menu` (business setup). A decline's `before` is `{ status, kind }` and a confirm's `{ status: "open" }`; a confirm's `after` is `{ status, kind, bookingId | reservationId, how }`.

### D17. Site content: facts in the settings, copy and photos in the app
- **The facts admin edits**, v4's "Guest page" card: `VenueSettings` gains `siteHeadline` (at most 120 characters), `siteAddress` (300), `siteHours` (300, free text such as "Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00"), `sitePhone` (40, shown as typed and dialled with its digits) and `siteMapUrl` (an `https://` link, 500), all optional. `GET /settings/site` and `PATCH /settings/site { …, requestsPerPhoneDay, version }` (`settings.site.manage`), version-checked on `VenueSettings` (DEC-0020) and audited as `settings.site-changed` (spec "Admin changes the opening hours"). `requestsPerPhoneDay` (1 to 50) edits `publicRequestsPerPhoneDay`. "Online requests: on" is the `requests` flag in `/admin/flags`, linked from the card.
- **The copy and photos Flamingo supplies** live in the app, because they change with a redesign, not daily: `apps/web/src/content/site.ts` (typed: each area's title, text and photo with its alternative text) and `apps/web/public/site/` (the photos). They are reviewed and shipped like code.
- **Placeholder plan** (spec "Details not filled in yet"): `site.ts` starts with v4's copy for the bar, lounge, restaurant and rooms, and each photo is a plain placeholder image with a `placeholder: true` mark. The home page leaves out a fact that is not set (no empty "Phone:" line) and shows the request links' fallback "Call us" only when a phone is set. While a photo is still a placeholder, `pnpm build` prints a warning naming it, and `/admin/site` lists the facts still unset, so nobody ships a half-filled site without knowing. Flamingo's real copy and photos replace the placeholders in one pull request, and its facts in one admin edit (Open Questions).
- The rooms section lists `publicRoomTypes` (name, guests, "from 2,400 ETB a night"), so rates are never copied into the content file (DEC-0007).

### D18. Caching the public pages
`cacheComponents` is on, so each page is a static shell with cached parts (`use cache`) and dynamic holes inside `<Suspense>`:

| Part | Cache | Made fresh by |
| --- | --- | --- |
| The menu (`/menu`, `/t/[qrCode]`) | `use cache`, `cacheTag("menu")`, `cacheLife({ stale: 30, revalidate: 300, expire: 3600 })`, over `menu.publicMenu(db, menuCache)`, which reads the Redis copy when Redis is on (ARCH-006 §4) | every menu write: `revalidateTag("menu", { expire: 0 })` |
| The site facts | `use cache`, `cacheTag("site")`, `cacheLife("hours")` | `PATCH /settings/site`: `revalidateTag("site", { expire: 0 })` |
| Room types and sections (home page, forms) | `use cache`, `cacheLife({ revalidate: 300 })`, no tag | their age; the routes check the database anyway (D4) |
| The table on `/t/[qrCode]` | not cached: `venue.publicTable` inside `<Suspense>`, one indexed query | — |
| The forms' token | not in the page: fetched by the browser (D5) | — |

- **Sold out on the next load** (spec "Item sold out"): EPIC-02/D5 marks the tag stale with `max`, which serves the next visitor the old page while the new one is made. This epic changes the profile to `{ expire: 0 }`, so the next visitor waits for the new menu; menu writes are few. The call moves from the realtime collector to `appCache.invalidate({ kind: "menu" })` in `apps/web/src/server/cache.ts`, right after the Redis generation is bumped, so Next never re-caches the old Redis copy. FEATURE-0813 records it as an amendment under EPIC-02/D5 and corrects ARCH-006 §3 and §4.
- `CachedData` gains `{ kind: "site" }`, which the site settings' update passes to `ctx.cache.invalidate` after its commit, and which the app handles with `revalidateTag("site", { expire: 0 })`.
- **More than one instance:** Next's cache is per instance unless a shared cache handler is set; a second instance may serve a menu up to its `revalidate` (5 minutes) old. One instance is the deployment today (docs/deploy.md); Risks.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109), FEATURE-0805 (PR #112):* `{ kind: "site" }` reaches only Next's `site` tag; `access-cache` skips it, since nothing else caches the site's facts. In `apps/web/src/server/public-site.ts` the menu is tagged `menu` and the site facts `site`; the room types and sections expire after 5 minutes, and the table read is not cached. Under Vitest `cacheTag` and `cacheLife` throw, so the tests mock `next/cache` and check only that the tags are expired.
- *2026-12-31, FEATURE-0807:* the build has no database, and a `use cache` read without request data would run during it. So the pages read through `apps/web/src/server/public-page.ts`, which waits for a request (`io()` from `next/cache`) before each cached read. The static shell holds only the fixed parts; the facts, the links and the rates are holes in `<Suspense>`, still cached as above once the server runs.

### D19. Table QR codes and the table page
- **The link** is `{origin}/t/{qrCode}`, where `origin` is `BETTER_AUTH_URL`'s, the address the app is served at (ARCH-006 §8). The code is 16 random bytes in base64url, never derived from the label (EPIC-02/D7; spec "Code not from the label").
- **Replace:** `POST /venue/tables/{id}/qr-code { version }` (`venue.table.manage`, in middleware) sets a new code and `qrIssuedAt`, version-checked, on a live table (a removed one is `not_found`), audited as `venue.table-qr-replaced` and signalled as `venue.changed` (spec "Old QR after replacement"). A call already open stays open.
- **Print:** the staff table view (`diningTableSchema`) has no code, and stays so. `GET /venue/tables/qr-codes` (`venue.table.manage`) answers every live table as `{ id, label, section, link, qrIssuedAt }`, ordered as the tables list, and the replace route answers the same entry for its table. The admin screen draws each link as an SVG QR code on the server, one table or a print sheet of all live tables, each with its label and "Scan to see the menu and call a waiter" (spec "Print a table's QR code"). Only holders of `venue.table.manage` ever see a code; waiters do not.
- **The table page** `/t/[qrCode]`: `venue.publicTable(db, qrCode)` answers `{ label }` for a live table's current code, else `null`. With a table, the page shows "Table V1", the menu and "Call waiter"; pressing it sends the call (with an `Idempotency-Key`) and shows "A waiter is on the way" (spec "Guest calls from the QR page"). With `null` (a replaced code, a removed table or a code never issued) it shows the menu, no call button, and "This QR code is out of date. Please ask a member of staff." (spec "Old QR after replacement"). Old codes are not kept, so a code that never existed reads the same, and the page reveals nothing about which codes were real.
- **The plain menu** `/menu` never shows a call button, and no public page lists tables (spec "Plain menu page"; DEC-0012). The call route itself answers 404 for any code that is not a live table's (EPIC-03/D7; spec "Call with a made-up code").

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0801 (PR #109), FEATURE-0806 (PR #111):* `tableQrCodeSchema` has `version` and lives in `site.ts`, so the replace button sends `{ version }` from the list. Replacing a code bumps the table's `version`, so the tables screen refetches the table before its next edit (it already does on `venue.changed`). The audit entry records only the old and new issue times. A new code is made by a copy of `tables.ts`'s private `newQrCode()` in `services/qr-codes.ts`; sharing one is a small follow-up.
- *2026-12-31, FEATURE-0811 (11.2):* the codes are drawn with the `qr` package (no dependencies of its own), at error correction M with a quiet zone of four squares. The pages read them through `drawnTableCodes` (`apps/web/src/server/table-codes.ts`), which checks `venue.table.manage` itself and caches nothing.

### D20. Nothing staff-only in public
- Each public read answers its own contract, so a field added to a staff view never reaches a guest: `publicMenuSchema` (categories in order with their sub-categories; items with `id`, `name`, `description`, `tags`, `soldOut` and serves with `name` and `price`; no `station`), `publicTableSchema` (`label`), `publicRoomTypeSchema` (`id`, `name`, `maxGuests`, `nightlyRate`, `description`), `publicSectionSchema` (`id`, `name`) and `siteSettingsPublicSchema` (the five facts).
- A test parses each public read's real answer with its schema in `strict` mode, and a Playwright check reads the public pages' text for staff names, bill amounts, guest names and room numbers from the demo seed (spec "Public menu page", "Table page shows no staff data").
- The public layout reads no session and renders no staff provider, so a signed-in staff member sees the same pages as a guest; the header links "Staff sign-in" to `/sign-in` (spec "Staff arrives at work").

### D21. Database rules
One migration, `public_site`, made with `--create-only`; `public_site_permissions` grants D8's permissions.

| Rule | Enforced by |
| --- | --- |
| The site facts | `VenueSettings.siteHeadline`, `siteAddress`, `siteHours`, `sitePhone`, `siteMapUrl` (nullable text); CHECK `venue_settings_site_texts` (the lengths of D17, `siteMapUrl` starting `https://`) |
| A sane phone limit | CHECK `venue_settings_requests_per_phone`: `publicRequestsPerPhoneDay` 1 to 50 |
| A stored phone is normalised | CHECK `booking_request_phone`: `phone ~ '^\+[0-9]{8,15}$'` |
| Texts and sizes | CHECKs `booking_request_guest_name` (trimmed, 1 to 100), `booking_request_note` (at most 500), `booking_request_party` (room 1 to 20, `booking_guests`'s range; lounge 1 to 100), `booking_request_length` (at most 60 nights) |
| A kind has only its own fields | CHECK `booking_request_kind_fields`: a room request has no `startsAt` or `sectionId`; a lounge one no dates or `roomTypeId` |
| A decision says who and when | CHECK `booking_request_decided`: `status = 'open'` exactly when `decidedAt` is null; an open request has no `declineReason`, `bookingId` or `reservationId` |
| A confirmed request is linked to its own kind | CHECK `booking_request_link`: `confirmed` and `room` imply `bookingId` set and `reservationId` null; `confirmed` and `lounge` the other way round; `declined` has neither |
| Decided lists are cheap | index `(status, decidedAt)` |
| A new notification kind | `NotificationKind` gains `booking_request` |

- `booking_request_shape`, `booking_request_decline_reason`, the unique `bookingId` and `reservationId`, the foreign keys and the two indexes stay as `init` made them. The phone limit (D5) and the date rules (D3) are the domain's, because they depend on the clock and the settings.
- `decidedById` keeps `ON DELETE SET NULL`: accounts are deactivated, never deleted (EPIC-01), so it is never cleared in practice.

### D22. Screens
- **The public layout** (`app/(public)/layout.tsx`; 375 px first, then desktop): the Flamingo brand, "Menu", "Book a room" and "Book a table" (as D7 allows), "Staff sign-in"; a footer with the address and map link, the hours and the phone (`tel:`). Light and dark follow the device, with no toggle (DEC-0030's tokens).
- **`/`** (v4's `guestV`): the headline, "See the menu" and "Book a room or table"; the bar and lounge, restaurant and rooms areas with their photos and the room types' rates; location, hours and contact (spec "Visitor opens the site").
- **`/menu`**: category chips and the items with their serves' prices in ETB (`Money`), "Sold out" on sold-out items; no call button (spec "Item sold out", "Plain menu page").
- **`/t/[qrCode]`**: the table's label, the menu, a "Call waiter" button fixed at the bottom; or the out-of-date message (D19).
- **`/request/room`** and **`/request/lounge`** (v4's booking part of `guestV`): the fields of D4, errors under their fields, "Send request", then "Request received. We will call you to confirm." with "Back to the site".
- **`/requests`** (front desk, 768 px and 375 px; admin's Oversight; v4's `webV`): chips Open (with the count), Confirmed and Declined, and Room, Table; cards with the name, the kind badge, the dates or time and party, the phone as a `tel:` link, the note, the age ("3 h ago") and the availability ("Free", "Not available on 13 Jan", "Date passed"); "Decline" (the preset reasons, D13) and "Make booking" or "Make reservation", which open EPIC-06's booking form (FEATURE-0609) or EPIC-05's reservation form (FEATURE-0502, 2.8) pre-filled from `prefill` and saved through D11; and "Link a booking already made", which searches `GET /inn/bookings?q=` by the phone, or the lounge's Today and Coming up lists. Live (D15).
- **`/admin/site`** (Business setup; v4's "Guest page" card): the five facts and the requests per phone, "See the guest page", and a link to the `requests` flag.
- **`/admin/tables`** (EPIC-02's screen, FEATURE-0208): "QR code" on each table, opening its printable code, "Print all codes", and "Replace code", which asks "The printed code for V1 will stop working. Replace it?".

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-31, FEATURE-0807:* the home page's location, hours and contact are the layout's footer ("Find us"), as in v4, not a second copy above it. While no headline is set, the page shows v4's, from `content/site.ts`, so it always has a heading. "Book a room or table" leads to the two request links further down the page, or straight to the only one offered.
- *2026-12-31, FEATURE-0811 (11.2):* a table's code and the print sheet are pages of their own under `/admin/tables` (`/admin/tables/qr-codes/[id]` and `/admin/tables/qr-codes`), because the server draws them (D19). "Replace code" is on the table's own code page, beside the code it replaces.

### D23. Demo seed
`pnpm db:seed` adds demo requests and site facts (FEATURE-0812, `apps/web/scripts/demo-requests.ts`, after the lounge and inn steps), relative to today in the venue's time zone:

- **Site facts**, each only while it is null: v4's headline "Bar, lounge, restaurant and rooms, all in one place", "Demo address, Addis Ababa", "Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00", "+251 900 000 000"; no map link.
- **Open:** Abebe Kebede, a Deluxe for 7 to 9 days ahead, 2 guests, "Arriving late, around 22:00", sent 2 hours ago; Lulit Haile, no room type, tomorrow for 2 nights, 3 guests, sent 40 minutes ago; Saba Tesfaye, the Terrace in 3 days at 20:00, 6 guests, "Anniversary", sent yesterday; Mikias Alemu, any area yesterday at 19:00, 4 guests, sent 3 days ago, so the queue shows "Date passed".
- **Confirmed:** a room request linked to the demo inn's Hiwot Lemma booking (EPIC-06/D27) and a lounge request linked to the demo lounge's Nardos Yilma reservation (EPIC-05/D17), with their guests' names, phones and dates, decided by the demo front desk (Ruth Assefa) 2 days ago; each only while that booking or reservation exists and no request links it.
- **Declined:** Tewodros Bekele, a Suite in 3 to 5 days, 2 guests, "No Suite free on those dates", decided by Ruth Assefa yesterday.
- **Notifications:** one `booking_request` per open request, to Ruth Assefa only.
- **No collision:** requests hold no room or table and the links are unique, so the other seeds' rows are untouched; the new guests' phones are `+251920111001` to `+251920111007`, apart from every other seed's; it writes no booking, reservation, bill or audit entry; it matches requests on kind, guest name and phone and adds only what is missing, so a second run changes nothing; and it refuses to run in production, as the other demo seeds do.

**Amendments** (the text above is kept as approved; where they differ, the amendment holds):

- *2026-12-29, FEATURE-0812 (PR #116):* the two linked requests carry the phone of the booking's or reservation's own guest, so the link screen's phone search finds them; only `+251920111001` to `…005` are used, by the five new guests. Each linked request is sent 30 minutes after its booking or reservation was made and decided 20 minutes later, never later than 2 days ago: Hiwot Lemma's 2 days ago and Nardos Yilma's yesterday, because the demo lounge books her one day back. Nardos Yilma's request takes the section of her table, L6. The site facts are set only while null, and there is no map link.

## Risks / Trade-offs

- **[A bot that runs JavaScript passes the token and the hidden field]** → The per-address and per-phone limits still bound it, and each request costs front desk a glance, not a room (DEC-0006). A CAPTCHA service can be added later behind the same middleware.
- **[Per-address limits are per instance without Redis]** → On one instance they hold; on several, each counts its own, so the budget is multiplied. The per-phone limit is in Postgres and holds everywhere.
- **[Shared addresses]** → A hotel's Wi-Fi or a mobile carrier's NAT may put many guests behind one address; 10 forms an hour is far above one family's use.
- **[The phone limit counts silent and real requests alike]** → It counts only stored rows, so silent drops never use a guest's allowance.
- **[Notifications to admin too]** → Admin holds every permission, so it is notified as `holdersOf` counts holders (D15); admin may dismiss them, and deciding clears them for everyone.
- **[A menu cached on another instance]** → At most 5 minutes old (D18); a shared cache handler fixes it when there is more than one instance.
- **[Availability is a hint]** → It is computed at read time and can be stale a second later; confirming runs the real rules (D10, D11).
- **[The create use cases are split for a transaction]** → `createBookingIn` and `createReservationIn` hold the bodies; `POST /inn/bookings` and `POST /reservations` call them unchanged, and their tests stay as they are.
- **[An old code reads like a fake one]** → By design (D19): the page tells nothing about which codes were real.

## Migration Plan

1. `public_site` and `public_site_permissions`, made with `--create-only` (D21). Existing rows pass: no `BookingRequest` exists outside tests, and the new `VenueSettings` columns are nullable.
2. `pnpm db:seed` gains the demo requests and site facts (D23).
3. Rollback: deploy the previous build. The new columns are nullable and the new CHECKs refuse only rows the previous build never writes; the previous build ignores the requests.

## Open Questions

Each has a proposed default, which the design above uses until the user answers.

- **An SMS to the guest when a request is decided (Q-06).** Proposed: none in v1; front desk phones the guest, and the decline reason is for staff (D13). Alternative: an SMS provider behind a port, sent from the decide transaction's outbox.
- **A deposit on room requests (Q-11).** Proposed: none; it conflicts with DEC-0006 (D2).
- **Requests whose date has passed.** Proposed: they stay open, flagged "Date passed", until front desk declines them (D2, D10). Alternative: an `expired` state set by a daily job.
- **Where the site content lives.** Proposed: the facts admin edits in `VenueSettings` through `/admin/site`, and the copy and photos in the app's content file, with placeholders until Flamingo sends them (D17). Alternative: everything in the content file, changed by a deploy.
- **What Flamingo must supply.** Proposed: photos of the bar, the lounge, the restaurant and a room (landscape, at least 1600 px wide), the copy for each area, the address with a map link, the opening hours and the public phone number (D17).
- **The per-address budgets.** Proposed: 10 form submits and 60 tokens an hour per address, beside the call's 10 a minute (D5).
- **Who is notified of a new request.** Proposed: every holder of `requests.request.handle`, admin included (D15).
- **A preferred room type and area.** Proposed: both optional, "No preference" and "Any area" (D4).
- **How far ahead guests may ask.** Proposed: rooms up to 365 days and 60 nights, as bookings (EPIC-06/D8); lounge tables up to 90 days (D3).
- **The length of a lounge request.** Proposed: not asked; front desk sets it when confirming, starting from the default length (D9).
- **The QR link's address.** Proposed: the app's own (`BETTER_AUTH_URL`) (D19). Alternative: a separate public domain.
- **The sold-out mark on the public menu.** Proposed: on the next page load, by expiring the `menu` tag at once (D18). Alternative: EPIC-02/D5's `max`, where the next visitor still sees the old page.
- **A reference number for the guest.** Proposed: none; the guest gets the message only (D6).
