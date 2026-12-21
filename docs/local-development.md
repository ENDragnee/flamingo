# Local development

Running the app, the databases and every test on your own machine, and the fixes for problems that have already cost someone time. Commands run from the repository root. Architecture is in ARCH-002 (tooling) and ARCH-008 (testing); this page is only the how-to.

## First run

1. Copy the settings and fill in the two that matter locally:

   ```bash
   cp .env.example .env
   ```

   - `BETTER_AUTH_SECRET`: the output of `openssl rand -base64 32`.
   - `REALTIME_DRIVER=memory`: no Ably key needed until live updates are worked on.

   Without `.env`, `next.config.ts` stops every `next` command (and `pnpm typecheck`) with "Failed to load next.config.ts" (EPIC-01/D8).

2. Install, then start Postgres for development (port 5434) and tests (port 5435). Redis is optional; leave `REDIS_URL` unset.

   ```bash
   pnpm install
   docker compose up -d --wait postgres postgres-test
   ```

3. Apply the migrations to the development database:

   ```bash
   pnpm exec turbo run build --filter=@waldo/env --output-logs=errors-only && pnpm --filter @waldo/db migrate:deploy
   ```

   Use `migrate:deploy`, not `pnpm db:migrate`: that runs `prisma migrate dev`, which can write a new migration when the schema has changed. The test database needs nothing; the Vitest harness migrates a template there on every run.

## Dev server

- `pnpm dev` builds every package through turbo, then starts `next dev` on port 3000. It also runs a production `next build` of the web app, because `@waldo/e2e` depends on it; this is slow but harmless.
- Once the packages are built, `pnpm --filter @waldo/web dev` starts only the app, much faster. Rebuild a package you changed with `pnpm exec turbo run build --filter=@waldo/<name>`.

## A staff account to sign in with

Until `pnpm seed:admin` exists (FEATURE-0102, task 2.5), make one by hand in the development database:

1. Hash a password with Better Auth's own function, from `packages/auth` so the import resolves:

   ```bash
   cd packages/auth && PASS='<password>' node --input-type=module -e 'import { hashPassword } from "better-auth/crypto"; console.log(await hashPassword(process.env.PASS))'
   ```

2. Insert a `User` row (`role = 'admin'`, `mustChangePassword = false`, `emailVerified = true`) and an `Account` row for it with `providerId = 'credential'`, `accountId` = the user's id and `password` = the hash, through `docker compose exec -T postgres psql -U flamingo -d flamingo`. Ids are UUIDs.
3. Put the email and password in `.env` as `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD`; the signed-in Playwright test uses them.

Admin lands on `/admin/staff`, a placeholder until the staff screen exists (FEATURE-0104). To see another role's screens, add a second account the same way with that role (`waiter`, `kitchen`, …); each role lands on its own first screen (ARCH-007 §3).

## Tests

| Command                         | Needs                                                          |
| ------------------------------- | -------------------------------------------------------------- |
| `pnpm test`                     | `postgres-test` running (`@waldo/auth` and `@waldo/db` use it) |
| `pnpm --filter @waldo/web test` | nothing; Vitest with jsdom and MSW                             |
| `pnpm test:e2e`                 | both databases, `.env`, and a Chromium                         |

- **Playwright** reads the root `.env` itself and serves the built app on port 3100 with its own `BETTER_AUTH_URL`. If the browser it downloaded is too old for the installed Playwright, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/google-chrome` (or another Chrome or Chromium) in `.env` instead of downloading one.
- The signed-in sign-in test skips unless `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD` are set.

## Troubleshooting

| Symptom                                                                                            | Cause                                                                                       | Fix                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Could not find the module "…" in the React Client Manifest` in `next dev`                         | Turbopack's dev cache still holds paths from before a client component was moved or renamed | Stop the dev server, `rm -rf apps/web/.next/dev`, start it again                                                                                                                                                                       |
| `Failed to load next.config.ts`                                                                    | `.env` missing or a setting malformed                                                       | See First run, step 1                                                                                                                                                                                                                  |
| `connect ECONNREFUSED 127.0.0.1:5435` (or `5434`)                                                  | Postgres is not running                                                                     | `docker compose up -d --wait postgres postgres-test`                                                                                                                                                                                   |
| `@waldo/auth` or `@waldo/db` tests fail on the first run after the test database starts, then pass | The template database is being created while tests start                                    | Run `pnpm test` again                                                                                                                                                                                                                  |
| Sign-in shows "Sign-in failed" (a 403)                                                             | The page's origin is not `BETTER_AUTH_URL`                                                  | Open the app at the URL `BETTER_AUTH_URL` names                                                                                                                                                                                        |
| Playwright says its browser is missing or too old                                                  | Downloaded browser does not match the installed Playwright                                  | Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (see Tests)                                                                                                                                                                                       |
| `git push` fails with `Permission denied (publickey)`                                              | SSH key not loaded in an agent                                                              | `eval "$(ssh-agent -s)" && ssh-add ~/.ssh/<key>`; or, when `gh` is signed in, push once over HTTPS: `git -c credential.helper= -c credential.helper='!gh auth git-credential' push https://github.com/ENDragnee/flamingo.git <branch>` |
