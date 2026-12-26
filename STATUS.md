# Status

The one place progress is tracked. The plan is [`openspec/roadmap.md`](openspec/roadmap.md), and each epic's `tasks.md` has the checkboxes. IDs are explained in [`docs/README.md`](docs/README.md); `pnpm docs <ID>` finds any of them.

**Last updated:** 2026-12-26

## Now

- **Active epic:** EPIC-01 (`add-staff-access`).
- **Done:** FEATURE-0100 (monorepo foundation), FEATURE-0101 (database, settings check, test harness) and FEATURE-0102 (sign-in, sessions and `pnpm seed:admin`).
- **In progress:** FEATURE-0103 (roles and authorization): the backend is done (3.1 to 3.7, 3.9 to 3.11), so roles are in the database and every request checks modules, permissions and rules (ARCH-005). Left, frontend: the Playwright check of the staff layout (3.8), which now draws from `screensFor`, and the `/change-password` page (3.12). Until 3.12, an account with a temporary password is sent to a page that does not exist.
- **Design:** screens follow the v4 prototype (DEC-0031); `@waldo/ui` carries its tokens and role colours. Its screens that no epic plans show a placeholder.
- **In progress:** FEATURE-0104 (staff management): the backend is done (4.1 to 4.6). `/api/v1/staff` lists, adds, edits, deactivates, reactivates and resets the password of staff accounts through `packages/core/src/staff`, audited in the same transaction, with the `own-account` and `last-active-admin` rules (ARCH-005 §2). Left, frontend: the admin staff screen (4.7). New accounts get a temporary password from admin, so they must change it at first sign-in; that needs `/change-password` (3.12). The screen picks roles from `GET /api/v1/roles` (9.1), which takes `staff.role.manage`; admin holds both.
- **Done:** FEATURE-0105 (audit log): `@waldo/audit` records failed sign-ins and refused requests (5.3, 5.4), the table is append-only for its owner and for the app's database role (5.1), and staff and role changes are audited in their transaction with the values before and after (5.2).
- **In progress:** FEATURE-0108 (feature flags): `@waldo/feature-flags`, the flag tables, per-caller evaluation and the admin route are done (8.1 to 8.4). Next are the browser provider and admin screen (8.5, 8.6, frontend).
- **In progress:** FEATURE-0106 (live updates): the backend is done (6.1, 6.2, 6.5). `@waldo/realtime` holds the port with memory and Ably adapters; `GET /api/realtime/token` gives a listen-only token for the topics the caller's permissions allow (`topicsFor`); every staff-management action signals `staff` after its transaction commits. 6.5 is checked against the memory realtime (`apps/web/tests/server/live-updates.test.ts`); its end-to-end check, a staff change in one browser showing in another within 3 seconds, waits for the Playwright test of 6.3. Left, frontend: `useLiveRefresh` (6.3) and the offline notice (6.4). `REALTIME_DRIVER=redis-sse` is not built and stops the app at start. The 6.3 Playwright test needs a transport two browsers can reach: ARCH-008 names `redis-sse`, which is not built, so 6.3 must either build it or run against an Ably test key.
- **In progress:** FEATURE-0109 (roles admin): the backend is done (9.1, 9.2, 9.4). `/api/v1/roles` lists roles (system or custom, staff count, stale permissions marked), creates and edits them with permissions and scopes (version-checked, DEC-0020) and deletes custom ones, audited as `role.created`, `role.updated` and `role.deleted`, and each write signals `staff` (`role.changed`) after commit. The `admin-role`, `system-role` and `role-in-use` rules refuse editing admin, deleting a system role and deleting a held role (ARCH-005 §2). Left, frontend: 9.3, 9.5, 9.6.

## Epics

| Epic    | Change                    | State                                             |
| ------- | ------------------------- | ------------------------------------------------- |
| EPIC-01 | `add-staff-access`        | Done: every task ticked; ready to archive         |
| EPIC-02 | `add-menu-and-venue`      | Design and tasks written                          |
| EPIC-03 | `add-table-service`       | Design and tasks written                          |
| EPIC-04 | `add-bill-payment`        | Specs drafted; needs Q-01 before design           |
| EPIC-05 | `add-lounge-reservations` | Specs drafted                                     |
| EPIC-06 | `add-inn-stays`           | Specs drafted                                     |
| EPIC-07 | `add-reporting`           | Specs drafted                                     |
| EPIC-08 | `add-public-site`         | Specs drafted                                     |
| EPIC-09 | `add-stock`               | Design and tasks written; behind the `stock` flag |

## Blockers

None.

## Waiting on you

### Decisions to confirm

| Decision                                                                          | Status   |
| --------------------------------------------------------------------------------- | -------- |
| DEC-0024: use cases call Prisma directly; ports only where there are two adapters | Proposed |
| DEC-0032: a live project board in Python (`pnpm board`) beside `pnpm docs:board`  | Proposed |

### Open questions

Once a question is answered, its answer becomes a DEC record (`pnpm docs:new dec "…"`, with `answers: Q-NN`) and the row is deleted. Q numbers are not reused.

| ID   | Question                                                                                                      | Epics                     | Proposed answer or note                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------- |
| Q-01 | Which payment provider charges mobile money: Chapa or YaGout?                                                 | EPIC-04, EPIC-06          | Specs are provider-neutral; must be chosen before EPIC-04 design                            |
| Q-02 | Is the YaGout POS integrated with the system, or standalone with typed approval codes?                        | EPIC-04                   | Standalone works today (DEC-0010); integrated becomes another adapter                       |
| Q-03 | Are refunds made through the provider in v1?                                                                  | EPIC-04                   | Payment has no refund path yet; likely a `Refund` model linked to Payment and GatewayCharge |
| Q-04 | What is the default lounge reservation length for overlap checks?                                             | EPIC-05                   | 2 hours                                                                                     |
| Q-05 | What are the check-in and check-out times?                                                                    | EPIC-06                   | 14:00 and 11:00                                                                             |
| Q-06 | Do guests get an SMS when a request is confirmed or declined?                                                 | EPIC-08                   | —                                                                                           |
| Q-07 | Is stock tracking in v1, or switched on after opening?                                                        | EPIC-09                   | The brief said not in v1; it ships behind the `stock` flag either way                       |
| Q-08 | Do ticket numbers restart at B-1 and K-1 each business day?                                                   | EPIC-03                   | The specs only say they count up                                                            |
| Q-09 | Are ticket hold, chase, remake and cancel (v2 prototype) added to `station-tickets` now or in a later change? | EPIC-03, EPIC-09          | —                                                                                           |
| Q-10 | Is M-Pesa a payment method? It is in the v2 prototype but not in the brief                                    | EPIC-04                   | In the `PaymentMethod` enum behind the `mpesa` flag                                         |
| Q-11 | Do website room requests take a deposit (v2 prototype)? It conflicts with DEC-0006                            | EPIC-08                   | Not modelled                                                                                |
| Q-12 | Does guest-call routing need a shift roster, or is "waiters on shift" the same as signed in?                  | EPIC-03                   | Signed in (live sessions); a roster only if rosters matter                                  |
| Q-13 | Are reused packages copied into `@waldo/*`, or shared from one registry?                                      | —                         | Copied today; a registry avoids drift but couples releases                                  |
| Q-14 | Which v4 behaviours that differ from the specs should replace them (list in DEC-0031)?                        | EPIC-03, EPIC-04, EPIC-05 | The specs stay; each change is its own DEC                                                  |
