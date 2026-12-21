# Status

The one place progress is tracked. The plan is [`openspec/roadmap.md`](openspec/roadmap.md), and each epic's `tasks.md` has the checkboxes. IDs are explained in [`docs/README.md`](docs/README.md); `pnpm docs <ID>` finds any of them.

**Last updated:** 2026-12-21

## Now

- **Active epic:** EPIC-01 (`add-staff-access`).
- **Done:** FEATURE-0100 (monorepo foundation) and FEATURE-0101 (database, settings check, test harness).
- **In progress:** FEATURE-0102 (sign-in and sessions): `@waldo/auth` and `@waldo/authz` are built and mounted (tasks 2.1 and 2.2). Next are the auth route, its scenario tests and `pnpm seed:admin` (2.3 to 2.5, backend). The sign-in page (2.6, frontend) is done at `/sign-in`: its Playwright check that the correct password lands on the role's first screen passes against a hand-made local admin (`E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` in `.env`; `.env.example` lists them). Each role lands on its first screen inside the staff frame.
- **In progress:** FEATURE-0103 task 3.8 (frontend): the `(staff)` layout with role navigation, sign-out and placeholder screens is in place (ARCH-007 §3). The navigation and session read are stand-ins until 3.4 (`screensFor`) and 3.6 (`requireStaff`) land. The box stays unticked until then, along with its Playwright check.
- **Design:** screens follow the v3 prototype (DEC-0029); `@waldo/ui` carries its tokens and role colours.
- **In progress:** FEATURE-0105 (audit log): `@waldo/audit` is built and records failed sign-ins and refused requests (5.3, 5.4). Staff changes are audited when FEATURE-0104 lands (5.2).
- **In progress:** FEATURE-0108 (feature flags): `@waldo/feature-flags`, the flag tables and per-caller evaluation are done (8.1 to 8.3). Next are the flag route (8.4, backend), and the browser provider and admin screen (8.5, 8.6, frontend).
- **Planned:** rule-based access (DEC-0028, superseding DEC-0025) rewrote FEATURE-0103 and added FEATURE-0109 (roles admin and module switches). FEATURE-0103 is next after FEATURE-0102.

## Epics

| Epic    | Change                    | State                                                                 |
| ------- | ------------------------- | --------------------------------------------------------------------- |
| EPIC-01 | `add-staff-access`        | In progress: FEATURE-0100 and FEATURE-0101 done; FEATURE-0102 started |
| EPIC-02 | `add-menu-and-venue`      | Design and tasks written                                              |
| EPIC-03 | `add-table-service`       | Design and tasks written                                              |
| EPIC-04 | `add-bill-payment`        | Specs drafted; needs Q-01 before design                               |
| EPIC-05 | `add-lounge-reservations` | Specs drafted                                                         |
| EPIC-06 | `add-inn-stays`           | Specs drafted                                                         |
| EPIC-07 | `add-reporting`           | Specs drafted                                                         |
| EPIC-08 | `add-public-site`         | Specs drafted                                                         |
| EPIC-09 | `add-stock`               | Design and tasks written; behind the `stock` flag                     |

## Blockers

None.

## Waiting on you

### Decisions to confirm

| Decision                                                                          | Status   |
| --------------------------------------------------------------------------------- | -------- |
| DEC-0024: use cases call Prisma directly; ports only where there are two adapters | Proposed |

### Open questions

Once a question is answered, its answer becomes a DEC record (`pnpm docs:new dec "…"`, with `answers: Q-NN`) and the row is deleted. Q numbers are not reused.

| ID   | Question                                                                                                      | Epics            | Proposed answer or note                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| Q-01 | Which payment provider charges mobile money: Chapa or YaGout?                                                 | EPIC-04, EPIC-06 | Specs are provider-neutral; must be chosen before EPIC-04 design                            |
| Q-02 | Is the YaGout POS integrated with the system, or standalone with typed approval codes?                        | EPIC-04          | Standalone works today (DEC-0010); integrated becomes another adapter                       |
| Q-03 | Are refunds made through the provider in v1?                                                                  | EPIC-04          | Payment has no refund path yet; likely a `Refund` model linked to Payment and GatewayCharge |
| Q-04 | What is the default lounge reservation length for overlap checks?                                             | EPIC-05          | 2 hours                                                                                     |
| Q-05 | What are the check-in and check-out times?                                                                    | EPIC-06          | 14:00 and 11:00                                                                             |
| Q-06 | Do guests get an SMS when a request is confirmed or declined?                                                 | EPIC-08          | —                                                                                           |
| Q-07 | Is stock tracking in v1, or switched on after opening?                                                        | EPIC-09          | The brief said not in v1; it ships behind the `stock` flag either way                       |
| Q-08 | Do ticket numbers restart at B-1 and K-1 each business day?                                                   | EPIC-03          | The specs only say they count up                                                            |
| Q-09 | Are ticket hold, chase, remake and cancel (v2 prototype) added to `station-tickets` now or in a later change? | EPIC-03, EPIC-09 | —                                                                                           |
| Q-10 | Is M-Pesa a payment method? It is in the v2 prototype but not in the brief                                    | EPIC-04          | In the `PaymentMethod` enum behind the `mpesa` flag                                         |
| Q-11 | Do website room requests take a deposit (v2 prototype)? It conflicts with DEC-0006                            | EPIC-08          | Not modelled                                                                                |
| Q-12 | Does guest-call routing need a shift roster, or is "waiters on shift" the same as signed in?                  | EPIC-03          | Signed in (live sessions); a roster only if rosters matter                                  |
| Q-13 | Are reused packages copied into `@waldo/*`, or shared from one registry?                                      | —                | Copied today; a registry avoids drift but couples releases                                  |
