# Status

The one place progress is tracked. The plan is [`openspec/roadmap.md`](openspec/roadmap.md), and each epic's `tasks.md` has the checkboxes. IDs are explained in [`docs/README.md`](docs/README.md); `pnpm docs <ID>` finds any of them.

**Last updated:** 2026-12-22

## Now

- **Active epic:** EPIC-01 (`add-staff-access`).
- **Done:** FEATURE-0100 (monorepo foundation), FEATURE-0101 (database, settings check, test harness), FEATURE-0102 (sign-in, sessions and `pnpm seed:admin`), FEATURE-0103 (roles and authorization) and FEATURE-0108 (feature flags).
- **FEATURE-0103:** roles are in the database and every request checks modules, permissions and rules (ARCH-005). The staff frame draws each role's screens (3.8), and a temporary password is changed at `/change-password` before any other screen opens (3.12, ARCH-007 §3). Playwright now runs against its own seeded database, `flamingo_e2e` on the test server (ARCH-008).
- **Design:** screens follow the v3 prototype (DEC-0029); `@waldo/ui` carries its tokens and role colours.
- **In progress:** FEATURE-0104 (staff management): the backend is done (4.1 to 4.6). `/api/v1/staff` lists, adds, edits, deactivates, reactivates and resets the password of staff accounts through `packages/core/src/staff`, audited in the same transaction, with the `own-account` and `last-active-admin` rules (ARCH-005 §2). Left, frontend: the admin staff screen (4.7). New accounts get a temporary password from admin and change it at first sign-in (`/change-password`). The screen also needs a list of roles to pick from, which arrives with the roles routes (9.1).
- **In progress:** FEATURE-0105 (audit log): `@waldo/audit` is built and records failed sign-ins and refused requests (5.3, 5.4). The table is append-only for its owner and for the app's database role (5.1). Staff changes are audited (5.2, staff part); role changes are audited when FEATURE-0109 lands, which completes 5.2.
- **FEATURE-0108:** flags are stored, evaluated per caller and enforced by the guard (8.1 to 8.4). The staff app reads them through OpenFeature and hides a switched-off module's screens as soon as its flags reload (8.5), and admin edits them at `/admin/flags`: on or off, default, window, role and person targets (8.6, ARCH-007 §5). Module names in the flag admin come with FEATURE-0109 (9.3).
- **Next, backend:** FEATURE-0109 (roles admin), FEATURE-0106 (live updates).
- **Planned:** rule-based access (DEC-0028, superseding DEC-0025) added FEATURE-0109 (roles admin and module switches).

## Epics

| Epic    | Change                    | State                                                        |
| ------- | ------------------------- | ------------------------------------------------------------ |
| EPIC-01 | `add-staff-access`        | In progress: FEATURE-0100 to FEATURE-0103, FEATURE-0108 done |
| EPIC-02 | `add-menu-and-venue`      | Design and tasks written                                     |
| EPIC-03 | `add-table-service`       | Design and tasks written                                     |
| EPIC-04 | `add-bill-payment`        | Specs drafted; needs Q-01 before design                      |
| EPIC-05 | `add-lounge-reservations` | Specs drafted                                                |
| EPIC-06 | `add-inn-stays`           | Specs drafted                                                |
| EPIC-07 | `add-reporting`           | Specs drafted                                                |
| EPIC-08 | `add-public-site`         | Specs drafted                                                |
| EPIC-09 | `add-stock`               | Design and tasks written; behind the `stock` flag            |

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
