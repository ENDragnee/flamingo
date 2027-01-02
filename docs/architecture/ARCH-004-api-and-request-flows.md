---
id: ARCH-004
title: API and request flows
status: draft
updated: 2027-01-02
---

# ARCH-004 · API and request flows

How writes and reads travel through the system, the API surface and the contract pipeline. The decisions are DEC-0016, DEC-0020 and DEC-0044.

## 1. Writes: one API, one path

Every state change goes through `/api/v1`. That gives one place for validation, authorization, idempotency, audit and the realtime signal, and one surface the hey-api client, e2e tests and any future mobile app all share. Server Actions are not used for domain writes.

```mermaid
sequenceDiagram
  autonumber
  participant C as Cashier tablet
  participant H as Hono /api/v1
  participant U as core.service.approveRound
  participant DB as Postgres
  participant RT as Realtime

  C->>H: POST /rounds/{id}/approve (Idempotency-Key, cookie)
  H->>H: requestId → session (Better Auth) → rate limit → idempotency check
  H->>U: ctx + validated input (zod, from contracts)
  U->>U: can(actor, "service.round.approve")
  U->>DB: BEGIN
  U->>DB: UPDATE Round SET status='approved' WHERE id=$1 AND status='pending'
  alt 0 rows
    U-->>H: Conflict("record_changed")
  else 1 row
    U->>DB: next ticket numbers, INSERT Ticket per station, link RoundItems
    U->>DB: INSERT AuditEntry (same tx)
    U->>DB: COMMIT
    U-->>H: ok + events [round.changed, ticket.created(bar), ticket.created(kitchen)]
  end
  H-->>C: 200 envelope (or 409 problem)
  H-)RT: after(): publish("bar", "kitchen", "floor", "cashier")
  RT-)C: other screens get a signal and refetch
```

- **Authorization** happens inside the use case (`can(actor, key)` plus row rules such as "only the bill's owner sends a round"). Pages, API routes, webhooks and cron all go through it, so none can skip it.
- **Conflicts** use conditional updates on status, or `version` for whole-record edits (`db.conditionalUpdate()`), as in DEC-0020.
- **Idempotency**: mutating requests from phones send an `Idempotency-Key`. A route that opts in with `idempotent()` (`packages/api/src/middleware/idempotency.ts`) stores the first answer for 24 h, in Redis when it is on and in the `IdempotencyKey` table otherwise, and replays it, with `Idempotent-Replayed: true`, on a retry over flaky Wi-Fi (DEC-0038). Keys are per caller; the same key with a different request is refused, and a repeat while the first still runs gets `conflict`. 5xx answers are not stored. The DB constraints (one pending charge, one open bill and so on) still stop doubles from requests sent without a key.
- **Signals** go out with Next's `after()` once the transaction commits. `after()` is best-effort, which is acceptable here: a lost signal is covered by the refetch on reconnect and a 60 s safety refetch on live screens. Payments never depend on `after()`.

## 2. Reads

- **Server Components** call `core` queries directly, with `ctx.actor` from `getActor()` (Better Auth session, deduplicated per request with React `cache`). There is no HTTP hop to itself. Following the Cache Components rule, session reads sit inside `<Suspense>`.
- **Live boards** (cashier queue, bar and kitchen queues, table board, room board) are client components. They use hey-api's TanStack Query options (`listTicketsOptions({ query: { station: "bar" } })`) and invalidate those queries when a realtime signal arrives.
- **Public pages** (home, menu, rooms, lounge, the table QR page) call the cached reads in `apps/web/src/server/public-site.ts` (`use cache`): the menu tagged `menu` and the site facts tagged `site`, both expired by `appCache.invalidate` after a write; the room types and sections for 5 minutes; the table's label uncached. They never expose staff or guest data (separate `public*` contracts, strict, EPIC-08/D18, D20).

## 3. API surface

| Mount                               | Who             | Notes                                                                                                                                                                           |
| ----------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/auth/*`                       | everyone        | Better Auth handler. Sign-up disabled; admin plugin.                                                                                                                            |
| `/api/v1/*`                         | signed-in staff | Domain API. OpenAPI 3.1 at `/api/v1/openapi.json`; Scalar docs in dev only.                                                                                                     |
| `/api/public/*`                     | guests          | `POST /tables/{qrCode}/call`; `GET /requests/token`, `POST /requests/room` and `/lounge`. Rate-limited per IP, and the requests per phone too.                                  |
| `/api/realtime/token`               | signed-in staff | Listen-only token for the role's topics: Ably's token request, or a signed SSE token.                                                                                           |
| `/api/realtime/stream?token=…`      | the SSE token   | Server-Sent Events stream of the token's topics (`redis-sse`, `memory`); ends with it.                                                                                          |
| `/api/webhooks/payments/{provider}` | provider        | Signature check, store GatewayEvent, settle the charge.                                                                                                                         |
| `/api/cron/{job}`                   | scheduler       | `Authorization: Bearer $CRON_SECRET`, GET or POST. Each job is idempotent. Built: `cleanup`, `outbox`, `charges-sweep` and `stock-sync` (every minute), `night-audit` (hourly). |

`/api/public` is its own Hono app, outside the staff guard and outside the `/api/v1` OpenAPI document. Table service (EPIC-03) adds to `/api/v1`: `GET`/`POST /day`; `POST /bills` (200 with the table's open bill, 201 with a new one), `GET /bills/{id}`, `POST /tabs`, `POST /tabs/{id}/move`; the draft lines, `POST /rounds/{id}/send` and `/edit`; `GET /approvals`, `POST /rounds/{id}/approve` and `/reject`; `GET /stations/{station}/tickets`, `POST /tickets/{id}/ready`, `/counter-serve` and `/served`; `GET /floor` and `GET /tabs`; `GET /notifications`, `POST /notifications/{id}/dismiss`; `GET /calls`, `POST /calls/{id}/attend`. Send, approve, reject, ready, counter serve, served, attend and the public call accept an `Idempotency-Key` (EPIC-03/D9, DEC-0038). A refused send is a 409 whose `details.reason` is `unavailable` or `prices_changed`. Every `Round` in an answer, on a bill, in the approval queue or from approve and reject, carries its station tickets (`id`, `station`, `label`, `status`, `readyAt`, `servedAt`, bar first; none before approval), read with the bill rather than one query per round (EPIC-03/D8). Lounge reservations (EPIC-05) add `GET`/`POST /reservations`, `PATCH /reservations/{id}`, `GET /reservations/upcoming`, `/reservations/places` (the live sections and tables, on `lounge.reservation.book`) and `/reservations/waiters` (the active waiters, on `lounge.reservation.seat`), `GET /reservations/{id}/tables`, `POST /reservations/{id}/seat`, `/cancel`, `/no-show` and `/left`, and `GET`/`PATCH /lounge/settings`. Each checks its `lounge.*` permission in the route's middleware, before `idempotent`, so with the `lounge` flag off every lounge route answers 403 `module-off`. Create, seat, cancel, no-show and left accept an `Idempotency-Key` (EPIC-05/D13). The fixed `/reservations/…` paths for the forms are mounted before `/reservations/{id}`, whose `PATCH` may leave the phone out to keep the saved one (EPIC-05/D7). A refused booking or seat is a 409 whose `details.reason` names the clash (`overlap` with `details.clash`), a warning to confirm (`over_capacity`, `section_full`) or the state (`not_booked`, `not_seatable_now`, `table_has_bill`, `not_started`, `bill_has_rounds`). Inn stays (EPIC-06) add, all tagged `inn`: `GET`/`POST /inn/room-types`, `PATCH /inn/room-types/{id}`, `GET`/`POST /inn/rooms`, `PATCH /inn/rooms/{id}`, `DELETE /inn/rooms/{id}` (with `{ version }` in its body), `GET`/`PATCH /inn/settings`; `GET`/`POST /inn/bookings` (the lists, with `view`, `q` and an opaque `past` cursor, which answers 422 on `cursor` for one it did not give; and create), `GET /inn/availability`, `GET`/`PATCH /inn/bookings/{id}`, `POST /inn/bookings/{id}/cancel` and `/no-show`; `GET /inn/bookings/{id}/rooms`, `POST /inn/bookings/{id}/check-in`, `/check-out`, `/departure` and `/move` (check-in and check-out answer `{ booking, folio }`); `GET /inn/bookings/{id}/folio`, `POST /inn/folios/{id}/payments`, `/charges` and `/lines/{lineId}/reverse`; `POST /inn/rooms/{id}/status`, `GET /inn/housekeeping`, `GET /inn/board`; and `GET /inn/rooms/chargeable` and `POST /bill-parts/{id}/room-charge`, which the inn API module mounts first, so `/inn/rooms/chargeable` comes before `/inn/rooms/{id}`. Every inn route checks its permission in the route's middleware before the body is read and before `idempotent`, so with the `inn` flag off each answers 403 `module-off`; the status route and the housekeeping board accept either of two permissions. Create, cancel, no-show, check-in, check-out, the folio's payments, charges and reversals, and the room charge accept an `Idempotency-Key`; the other writes are version-checked (EPIC-06/D23). A refused inn write is a 409 whose `details.reason` is one of `INN_CONFLICT_REASONS` (for example `no_room_free` with `details.nights`, `room_booked` with `details.clash`, `room_out_of_order`, `room_not_ready`, `room_occupied`, `not_allowed_now`, `not_checked_in`, `checked_in`, `not_live`, `balance_due`, `folio_closed`, `room_not_occupied`). The room charge is the first staff route that answers `rate_limited` (429) with a `Retry-After` header, which it sets from `details.retryAfter`. `Charge` has an optional `folioId`, `PaymentReviewEntry.bill` is nullable with an optional `folio`, and `/charges/{id}` (poll, the one-time code, cancel) serves folio charges to holders of `inn.folio.manage` (EPIC-06/D17). Reporting (EPIC-07) adds the read-only `GET /reports/dashboard`, `GET /reports/revenue`, `/reports/tips` and `/reports/exceptions` with an `/export` each, and `GET /audit`, `/audit/actors`, `/audit/export` and `/audit/{id}` (tags `reports` and `audit`; `/audit/actors` and `/audit/export` are mounted before `/audit/{id}`). Every one checks its permission in its middleware before the query is read: the reports on `reporting.dashboard.view` or `reporting.report.view`, which the `reporting` flag switches off, and the audit routes on `staff.audit.view`, which it does not. Ranges are `from` and `to` (`YYYY-MM-DD`, at most 366 days); `kinds` and `actions` are comma-separated lists (`?kinds=discount,comp`), and an unknown item refuses the whole field. The exceptions list and the audit log page 50 at a time with an opaque `cursor`. An export answers `text/csv; charset=utf-8` with a byte-order mark, `Content-Disposition: attachment` and `Cache-Control: no-store` (`csv()` and `csvResponse()` in `http.ts`), at most 10,000 rows, and records `report.exported`. A report cut off by its 10-second statement timeout answers `unavailable` (EPIC-07/D1, D2, D12 to D16). Booking requests (EPIC-08) add, tagged `requests`, `GET /requests` (`view` of `open`, `confirmed` or `declined`, `kind`, and an opaque `cursor`, 50 a page, with the open counts by kind; 422 on `cursor` for one the view did not give), `GET /requests/{id}` (with the form's prefill while it is open), `POST /requests/{id}/decline` (a reason of 1 to 200 characters), and `POST /requests/{id}/booking` and `/reservation`, which take exactly one of the booking or reservation to save and the id of one to link. The reads check `requests.request.view`, the writes `requests.request.handle`, and the two confirms also `inn.booking.manage` or `lounge.reservation.book`, all in the route's middleware before the body is read and before `idempotent`, so with `requests` off each answers 403 `module-off`; the three writes accept an `Idempotency-Key`, and a refused one is a 409 whose `details.reason` is one of `REQUEST_CONFLICT_REASONS` (`not_open` with `details.status`, `wrong_kind`, `not_live`, `already_linked` with `details.requestId`) or `record_changed`. The website's settings are `GET`/`PATCH /settings/site` on `settings.site.manage`, and the tables' QR codes `GET /venue/tables/qr-codes` and `POST /venue/tables/{id}/qr-code` (`{ version }`) on `venue.table.manage`, mounted before `/venue/tables/{id}`. The guest routes are mounted on `/api/public` from the `requests` module's `public.ts`: each checks its address budget (`request-token` 60 an hour, `request-form` 10 an hour), then the `requests` flag and the `inn` or `lounge` flag as a guest sees them, then `idempotent` keyed by the address, before the body is read. A form posted too fast or with the hidden field filled answers the same 201 as a saved one; an old token answers 422 on `formToken`, and the per-phone limit 429 with `Retry-After` (EPIC-08/D4 to D6, D8, D9, D11 to D14, D19, D20). Stock (EPIC-09) adds, tagged `stock`: `GET`/`POST /stock/items` (the list, not paged, of the stations the caller may see, low first), `GET`/`PATCH /stock/items/{id}`, `POST /stock/items/{id}/archive` and `/restore`; `POST /stock/items/{id}/receipts`, `/waste` and `/counts` (a count sends `onHandSeen`); `GET /stock/items/{id}/movements` (50 a page, newest first, with `balanceAfter`, `kinds` and an opaque `cursor`, 422 on `cursor` for one it did not give); `GET /stock/recipes?itemId=` and `PUT /stock/recipes/{serveId}` (`{ version, components }`); and `GET /stock/servings-left` on `menu.item.view`, uncached. The list, one item and the history check `stock.item.view` and waste `stock.waste.record` with `requirePermissionInAnyScope` in middleware, and the use case checks the item's own station (`out-of-scope`); the other `stock.*` routes check their admin permission in middleware, all before the body is read and before `idempotent`, so with `stock` off each answers 403 `module-off`. Servings left is the exception: it follows the flag's value for the venue and then answers `{ tracking: false, serves: [] }`. The movements, the item writes and the recipe save accept an `Idempotency-Key`; the movement posts and the item create answer 201. A refused stock write is a 409 whose `details.reason` is one of `STOCK_CONFLICT_REASONS` (`name_taken` with `details.archived`, `in_use`, `in_recipes` with `details.serves`, `archived`, `moved_since_read` with `details.onHand`, `serve_retired`) or `record_changed`; with tracking on, adding a serve with none left is a 409 `none_left` and sending it `unavailable` (EPIC-09/D4, D10, D12 to D16).

Next mounts it all with one optional catch-all route, `apps/web/src/app/api/[[...route]]/route.ts`, which exports `GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE` as the fetch handler from `createApiHandler()` in `@waldo/api`.

### 3.1 Modules and wiring

```text
packages/api/src/
├── app.ts         mounts health, then each module in MODULES order, then the platform apps
├── deps.ts        ApiDeps: the platform's deps, and modules: ApiModules
├── http.ts        route helpers every module shares: json, problem, body, idParam, unwrapped, csv
├── errors.ts, middleware/
├── platform/      health, realtime, public, cron, webhooks
└── modules/       settings, staff, menu, venue, service, billing, notifications, calls, lounge, inn, reporting, requests, stock
    └── <module>/  deps.ts (its entry of ApiModules), index.ts (<module>Module(deps)), routes/
```

- `ApiDeps` holds the platform's dependencies at the top level (`clock`, `authHandler`, `guard`, `idempotency`, `realtime`, `webhooks`, `rateLimit`, `cron`) and `modules?: ApiModules`, one optional entry per module typed by that module's `deps.ts`. A module the app leaves out answers `unavailable`.
- `<module>Module(deps)` returns the module's routes as one `OpenAPIHono`, reading `deps.modules?.<module>` and the platform's `guard`, `idempotency` and `clock`. `app.ts` mounts them from `MODULES`, whose order is the OpenAPI document's; a module missing from it is a type error, and a new one goes at the end.
- `notifications` and `calls` are API modules of their own though their use cases live in core's `staff` and `service`, and `/day` sits in `service` while `/day/close`, `/days/{id}` and `/settings/payments` sit in `billing`, so that the OpenAPI document keeps its order.
- A module imports `http.ts`, `errors.ts`, `deps.ts` and `middleware/`, never another module; `platform/` imports no module, and `public.ts` reads the guest call from `deps.modules?.calls` (ARCH-002 §2). The `requests` module also exports `requestsPublicRoutes`, which `app.ts` mounts on `/public` after the platform's public app.
- The app's wiring is one file per module, `apps/web/src/server/api/<module>.ts`, which builds that module's entry from core's use cases and the app's contexts and caches, and `platform.ts` for the rest of `ApiDeps`. `route.ts` only spreads `platform` and lists the modules. `createCore()` is called once, in `apps/web/src/server/core.ts`: `staff.ts` runs its listeners through it, and `service.ts` its stock hooks (ARCH-003).

## 4. Contract pipeline (hey-api)

```mermaid
flowchart LR
  contracts["@waldo/contracts<br/>zod schemas"] --> routes["@waldo/api<br/>createRoute({ request, responses })"]
  routes -- "spec:generate" --> spec["packages/api/openapi.json<br/>(committed)"]
  spec -- "openapi-ts" --> client["@waldo/api-client<br/>src/generated: types, zod, sdk, react-query"]
  client --> web["apps/web client components"]
  client --> e2e["tests/ (API setup in e2e)"]
```

- `openapi-ts.config.ts` uses the maya-flix plugin list: `@hey-api/client-fetch` (`throwOnError: true`), `@hey-api/typescript`, `zod`, `@hey-api/sdk`, `@tanstack/react-query`.
- `pnpm api:contract` regenerates both files. CI runs `pnpm api:contract:check`, which fails when `openapi.json` or the generated client is stale.
- Response envelope and errors follow maya-flix: `{ data }` on success, and `{ error: { code, message, details? } }` with codes from `contracts/errors.ts` (`validation`, `unauthenticated`, `forbidden`, `not_found`, `record_changed`, `charge_pending`, `rate_limited`, …).
