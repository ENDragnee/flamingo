# Local development

Running the app, the databases and every test on your own machine, and the fixes for problems that have already cost someone time. Commands run from the repository root. Architecture is in ARCH-002 (tooling) and ARCH-008 (testing); this page is only the how-to.

## First run

1. Copy the settings and fill in the two that matter locally:

   ```bash
   cp .env.example .env
   ```

   - `BETTER_AUTH_SECRET`: the output of `openssl rand -base64 32`.
   - `REALTIME_DRIVER=memory`: no Ably key needed; live updates work within one `pnpm dev` process. `redis-sse` needs Redis on (below), as `pnpm test:e2e` has it.

   Without `.env`, `next.config.ts` stops every `next` command (and `pnpm typecheck`) with "Failed to load next.config.ts" (EPIC-01/D8).

2. Install, then start Postgres for development (port 5434) and tests (port 5435). Redis is optional and off by default (`REDIS_ENABLED=false`; see "Redis" below).

   ```bash
   pnpm install
   docker compose up -d --wait postgres postgres-test
   ```

3. Apply the migrations to the development database:

   ```bash
   pnpm exec turbo run build --filter=@waldo/env --output-logs=errors-only && pnpm --filter @waldo/db migrate:deploy
   ```

   Use `migrate:deploy`, not `pnpm db:migrate`: that runs `prisma migrate dev`, which can write a new migration when the schema has changed. The test database needs nothing; the Vitest harness migrates a template there on every run.

## Redis

The app uses Redis only with `REDIS_ENABLED=true` (DEC-0037); off, it uses in-memory and Postgres fallbacks and ignores `REDIS_URL` (ARCH-006 §4). To turn it on locally:

1. Start the `redis` service from `docker compose` (port 6379, or `FLAMINGO_REDIS_PORT`):

   ```bash
   docker compose up -d --wait redis
   ```

2. Set in `.env`, then restart `pnpm dev`:

   ```dotenv
   REDIS_ENABLED=true
   REDIS_URL=redis://localhost:6379
   ```

   `REALTIME_DRIVER=redis-sse` now works too. Keys start with `{REDIS_KEY_PREFIX}:development:`.

The server tests run with Redis off. To run them with it on, set `TEST_REDIS_URL` to a Redis database of its own, such as `redis://localhost:6379/1`, so they never touch the development keys; each test file then gets a key prefix of its own.

## Dev server

- `pnpm dev` builds every package through turbo, then starts `next dev` on port 3000. It also runs a production `next build` of the web app, because `@waldo/e2e` depends on it; this is slow but harmless.
- Once the packages are built, `pnpm --filter @waldo/web dev` starts only the app, much faster. Rebuild a package you changed with `pnpm exec turbo run build --filter=@waldo/<name>`.

## A staff account to sign in with

Set `ADMIN_SEED_EMAIL` and `ADMIN_SEED_PASSWORD` (8 characters or more) in `.env`, then, with the migrations applied:

```bash
pnpm seed:admin
```

It creates the first admin and does nothing once one exists. The password is temporary: sign-in sends the account to `/change-password`, where you choose your own before any other screen opens.

For something to look at, load the demo menu (the v2 prototype's categories, items and serves), its 4 sections and 15 tables:

```bash
pnpm db:seed
```

It adds only what is missing, so running it again changes nothing, and it never edits a row that is already there.

It also adds the v2 prototype's staff, one account per role (for example `abel@demo.flamingo.test`, a waiter; `dawit@demo.flamingo.test`, the cashier; `liya@demo.flamingo.test`, the bartender; `meron@demo.flamingo.test`, the kitchen). They all sign in with the password `flamingo demo`; the full list is `DEMO_STAFF` in `apps/web/scripts/demo-service.ts`. On a database that has never had a business day, it then opens one with v2's open bills, tabs and tickets, so the floor, cashier and station boards have data. Because the password is known, `pnpm db:seed` refuses to run when `NODE_ENV` is `production`.

On a database that has never had a business day, it first adds 28 closed days before the demo day (`apps/web/scripts/demo-history.ts`), so the reports and the activity log have history. Dawit Bekele opens and closes each day. Each has table bills and two tabs paid by cash, card, Telebirr and CBE Birr, some with tips. Across the days there are discounts, comps, a void, rejected rounds, manual and typed card payments, an overpayment and two cash differences, each with its audit entries. Run `pnpm seed:admin` first: the first admin approves the large discounts and reviews the older manual payments, and without one those are left out or left waiting. A database seeded before has no history; reset it to see the history.

For payments it sends Telebirr, CBE Birr and Card to the `simulated` provider, leaving any method admin has already set. While the day it opened is still open, it adds five served bills to it, one per table that has no bill that day (`DEMO_PAYMENT_BILLS` in `apps/web/scripts/demo-payments.ts`):

- L3, paid in cash with a tip, so the bill is closed and the table free;
- L5, split evenly, with part 1 paid by Telebirr through the simulated provider;
- T1, split by item, with part 1 paid by CBE Birr typed in by hand, which puts it on admin's review list;
- V1, with a comp and a discount applied;
- B1, with a discount above the limit waiting for admin.

The waiting discount notifies the admins that exist when the seed runs, so run `pnpm seed:admin` first.

For the lounge it adds five reservations booked by the front desk (`apps/web/scripts/demo-lounge.ts`): two tonight (a VIP section booking and a Lounge section booking), one on table L6 in two days, one cancelled and one no-show from yesterday. None is seated, and none uses a table with a demo bill. They show while the `lounge` flag is on, which is its default. Because Card has a provider, a card typed in with its POS reference needs a reason.

For the inn it adds v4's four room types and fourteen rooms, and twelve bookings, all made by Ruth Assefa (front desk) (`apps/web/scripts/demo-inn.ts`): five guests in house (Daniel Mekonnen in 102 is due out today), Feven Mamo checked out of 103 today, two arriving today and four later, one of them by type. Kebede Tadesse (housekeeping) sees 105 dirty with an arrival, 106 being cleaned and 205 out of order. The in-house folios carry their due nights and some cash deposits, and Ahmed Ali's folio in 301 carries a bar tab Hana Girma charged to the room. The payments, Feven's stay and the tab are added only while the demo day is open; a later run adds them once one is. It all shows while the `inn` flag is on, which is its default.

For the website it sets the site facts admin edits on `/admin/site` (a headline, `Demo address, Addis Ababa`, the hours and a phone), each only while it is empty, and adds seven booking requests (`apps/web/scripts/demo-requests.ts`): four open ones, from Abebe Kebede (a Deluxe in a week), Lulit Haile (no room type, from tomorrow), Saba Tesfaye (the lounge) and Mikias Alemu, whose date has passed; two confirmed by linking the inn's Hiwot Lemma booking and the lounge's Nardos Yilma reservation; and one declined, Tewodros Bekele's Suite. Each open request has a `booking_request` notification for Ruth Assefa (front desk). The new guests' phones are `+251920111001` to `+251920111005`.

Last, it adds the v2 prototype's stock (`apps/web/scripts/demo-stock.ts`): 22 bar and 24 kitchen stock items, each with an opening count (no business day), and recipes for 61 of the demo menu's serves, from the cocktail specs, the pour sizes and one piece per bottled beer and soft drink. It writes no consume row, notification or sold out. The `stock` flag stays off, so tickets use no stock until admin switches it on (with the flag on, Campari gives 4 Negronis and the 4,160 ml of Johnnie Walker Black 104 singles).

To run the daily cleanup job by hand, set `CRON_SECRET` (32 characters or more) in `.env` and call:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/cleanup
```

Admin lands on `/admin/today`, the Overview (ARCH-007 §22). To see another role's screens, change the account's `role` the same way (`waiter`, `kitchen`, …); each role lands on its own first screen (ARCH-007 §3).

## Tests

| Command                         | Needs                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm test`                     | `postgres-test` running (`@waldo/auth`, `@waldo/db` and `@waldo/web` use it)           |
| `pnpm --filter @waldo/web test` | `postgres-test` for the `server` project; `--project ui` needs nothing (jsdom and MSW) |
| `pnpm test:e2e`                 | both databases, `.env`, and a Chromium                                                 |

- **Playwright** reads the root `.env` itself and serves the built app on port 3100 with its own `BETTER_AUTH_URL`. If the browser it downloaded is too old for the installed Playwright, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome` (or another Chrome or Chromium) in `.env` instead of downloading one.
- **Two checkouts at once:** the Vitest harness names its databases per package (`waldo_db_template`, `waldo_db_w1`, …), so two worktrees testing the same package on one server wipe each other's. Give each its own `TEST_DATABASE_NAMESPACE` (lowercase letters, digits and `_`, up to 20) in its `.env`, and the names become `waldo_db_<namespace>_template`, `waldo_db_<namespace>_w1`.
- Playwright never uses the development database. Before it starts the app it rebuilds `flamingo_e2e` on the `postgres-test` server and seeds its own accounts (`tests/e2e/support/accounts.ts`), so every run starts from the same state. It never reuses a server already on port 3100: stop one you started yourself first.

## Project board

`pnpm board` serves the live project board on `http://localhost:9001` (`--port 9100` when that port is taken): epics, features, tracks, pull requests and branches, read from `main` and GitHub (ARCH-010). It needs Python 3.9 or later, Node, git and `gh` signed in (`gh auth login`); nothing to install. Delete `scripts/board/.cache/` to make it read everything again. Its tests (`pnpm test:board`, also run by `pnpm test`) never reach GitHub.

## Troubleshooting

| Symptom                                                                                                          | Cause                                                                                       | Fix                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Could not find the module "…" in the React Client Manifest` in `next dev`                                       | Turbopack's dev cache still holds paths from before a client component was moved or renamed | Stop the dev server, `rm -rf apps/web/.next/dev`, start it again                                                                                                                                                                       |
| `Failed to load next.config.ts`                                                                                  | `.env` missing or a setting malformed                                                       | See First run, step 1                                                                                                                                                                                                                  |
| `connect ECONNREFUSED 127.0.0.1:5435` (or `5434`)                                                                | Postgres is not running                                                                     | `docker compose up -d --wait postgres postgres-test`                                                                                                                                                                                   |
| `@waldo/auth`, `@waldo/db` or `@waldo/web` tests fail on the first run after the test database starts, then pass | The template database is being created while tests start                                    | Run `pnpm test` again                                                                                                                                                                                                                  |
| Many tests fail with `Test timed out`, different ones each run                                                   | The computer is slow just then: a power-saver profile, or memory full                       | On Linux, `powerprofilesctl set balanced`; close other programs, then run `pnpm test` again                                                                                                                                            |
| Sign-in shows "Sign-in failed" (a 403)                                                                           | The page's origin is not `BETTER_AUTH_URL`                                                  | Open the app at the URL `BETTER_AUTH_URL` names                                                                                                                                                                                        |
| Playwright says its browser is missing or too old                                                                | Downloaded browser does not match the installed Playwright                                  | Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (see Tests)                                                                                                                                                                                       |
| On NixOS, Playwright's Chromium will not start (missing shared libraries)                                        | NixOS cannot run the generic Linux binary Playwright downloads                              | Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` in `.env` to the Chromium in the Nix `playwright-browsers` package: find it with `ls -d /nix/store/*-playwright-browsers`, then use `<that path>/chromium-<n>/chrome-linux64/chrome`              |
| `git push` fails with `Permission denied (publickey)`                                                            | SSH key not loaded in an agent                                                              | `eval "$(ssh-agent -s)" && ssh-add ~/.ssh/<key>`; or, when `gh` is signed in, push once over HTTPS: `git -c credential.helper= -c credential.helper='!gh auth git-credential' push https://github.com/ENDragnee/flamingo.git <branch>` |
