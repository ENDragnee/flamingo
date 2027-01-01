# Deploying Flamingo

How to run Flamingo for real on three kinds of host: a VPS with Docker Compose, shared hosting that runs a Node app, and Vercel with Neon and Ably. All three run the same app, `apps/web`, a Next.js server that also serves the API (DEC-0013, ARCH-001). To run it on your own machine, see [`local-development.md`](local-development.md).

## What every deployment needs

- **PostgreSQL 18.** One database. Migrations run before the app starts (see "The database").
- **A realtime transport** for live updates (ARCH-006 §3), chosen with `REALTIME_DRIVER`:
  - `ably` works on every host, serverless included. It needs `ABLY_API_KEY`.
  - `redis-sse` suits a VPS. It uses Redis pub/sub and a stream from the app. It needs `REDIS_ENABLED=true`, `REDIS_URL` and a host that keeps a connection open for minutes.
  - `memory` works only for tests and a single local process.
- **Node 22 or newer** wherever the server runs. The Docker image uses Node 24.
- **HTTPS in front of the app.** Session cookies are secure, and Better Auth accepts requests only from `BETTER_AUTH_URL`.

### Settings

The server checks its settings when it starts (`apps/web/src/instrumentation.ts`) and stops with a clear message when one is missing or wrong (`apps/web/src/env-schema.ts`). `.env.example` lists them with comments.

| Setting                                                      | Required                  | Notes                                                                                                                                             |
| ------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                               | yes                       | `postgres://` or `postgresql://`. Use the app's own login (see "The database"), not the owner.                                                    |
| `DATABASE_POOL_MAX`                                          | no (10)                   | Connections per server process. Keep it small on serverless hosts (2 or 3) and use the provider's pooled URL.                                     |
| `BETTER_AUTH_SECRET`                                         | yes                       | At least 32 characters: `openssl rand -base64 32`. It signs sessions and, under `redis-sse`, live-update tokens. Changing it signs everyone out.  |
| `BETTER_AUTH_URL`                                            | yes                       | The public URL, for example `https://desk.example.com`.                                                                                           |
| `REALTIME_DRIVER`                                            | no (`ably`)               | `ably`, `redis-sse` or `memory`.                                                                                                                  |
| `ABLY_API_KEY`                                               | with `ably`               | Server-only. Browsers get listen-only tokens and never see the key.                                                                               |
| `REDIS_ENABLED`                                              | no (`false`)              | `true` to use Redis (DEC-0037): shared rate limits, caches and `redis-sse`.                                                                       |
| `REDIS_URL`                                                  | with `REDIS_ENABLED`      | `redis://` or `rediss://`. Ignored while `REDIS_ENABLED` is off.                                                                                  |
| `REDIS_KEY_PREFIX`                                           | no (`flamingo`)           | Set a different one when two deployments share one Redis.                                                                                         |
| `FEATURE_FLAGS`                                              | no                        | Modules switched on by default for this deployment, comma-separated (`stock`). Admin's stored setting wins (ARCH-006 §9).                         |
| `VENUE_TIME_ZONE`                                            | no (`Africa/Addis_Ababa`) |                                                                                                                                                   |
| `ADMIN_SEED_EMAIL`, `ADMIN_SEED_PASSWORD`, `ADMIN_SEED_NAME` | first run only            | Used by `seed:admin` to create the first admin, who must change the password at first sign-in. Remove the password from the host once it has run. |
| `PORT`, `HOSTNAME`                                           | standalone server         | Where `server.js` listens. Use `HOSTNAME=0.0.0.0` in a container.                                                                                 |

> **Client addresses.** The sign-in rate limit counts attempts by the first `X-Forwarded-For` address (ARCH-006 §2). Put the app behind a proxy that sets that header itself, as Caddy, nginx, Vercel and most panels do. If browsers can reach the app directly, they can send their own header and get around the limit.

## Building

From the repository root:

```bash
pnpm install --frozen-lockfile
```

```bash
pnpm build
```

`next.config.ts` checks the settings during the build too, so the build needs them set. Only their shape matters at build time: no secret is built into the output, and the server reads the real values when it starts. The Dockerfile uses placeholders for this.

`output: "standalone"` makes `apps/web/.next/standalone`, a server that runs without `node_modules` installed. Its tracing starts at the repository root, so the folder mirrors the monorepo and the server is `apps/web/server.js` inside it. Next leaves the static files out of it; the app's build copies `.next/static` and `public` in afterwards (`apps/web/scripts/copy-standalone-assets.mjs`), so the folder runs as it is.

The build ends with a warning that names each photo of the public site that is still a placeholder (ARCH-007 §24). It does not fail.

Start the server with the settings in its environment:

```bash
PORT=3000 HOSTNAME=0.0.0.0 node apps/web/.next/standalone/apps/web/server.js
```

The build reads the root `.env` (`next.config.ts`) but does not copy it into `standalone`, so no setting ends up in the output folder. Check with `find apps/web/.next/standalone -name ".env*"`, which should list nothing.

## The database

1. **Migrate** with the owner's URL:

   ```bash
   DATABASE_URL=postgres://owner@host/db pnpm --filter @waldo/db migrate:deploy
   ```

   It applies every pending migration in `packages/db/prisma/migrations` and never resets data. Run it before each new version starts.

2. **Give the app its own login.** The migrations create a `flamingo_app` role. It can read and write every table but only insert into the append-only ones, such as the audit log (DEC-0018, ARCH-006 §1). Create a login in that role and use it as the app's `DATABASE_URL`:

   ```sql
   CREATE ROLE flamingo_web LOGIN PASSWORD '…' IN ROLE flamingo_app;
   ```

   On a host where the migration user cannot create roles, the migration skips this step with a notice. The append-only triggers still apply.

3. **Create the first admin**, once:

   ```bash
   ADMIN_SEED_EMAIL=… ADMIN_SEED_PASSWORD=… pnpm seed:admin
   ```

   Running it again changes nothing.

## VPS with Docker Compose

A single server running PostgreSQL, Redis, the migrations and the app in containers. Live updates use `redis-sse`.

- **The image:** `Dockerfile` at the repository root builds it.
  - The default `runtime` target holds only the standalone server and runs `node apps/web/server.js` as the `node` user.
  - The `tools` target holds the whole built workspace, for migrations and `seed:admin`.
  - `.dockerignore` keeps every `.env` file, `node_modules` and earlier build output out of the build context.
- **Compose:** `deploy/docker-compose.yml` runs `postgres`, `redis`, `migrate` and `web`.
  - `migrate` applies the migrations, then runs `seed:admin` when `ADMIN_SEED_EMAIL` is set.
  - `web` starts once `migrate` has finished.

1. On the server, put the settings in `.env.production` at the repository root. Never commit it. It needs `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, and the `ADMIN_SEED_*` settings for the first run. Set `APP_DATABASE_URL` once the `flamingo_web` login exists (see "The database"); until then the app uses the owner.
2. Start everything:

   ```bash
   docker compose -f deploy/docker-compose.yml --env-file .env.production up -d --build
   ```

3. Put a TLS proxy in front of port 3000, for example Caddy with `reverse_proxy localhost:3000`. Caddy streams responses, so live updates work with no extra setting.
   - With nginx, add `proxy_buffering off;` and a long `proxy_read_timeout` (at least 60 s) for `/api/realtime/stream`. The app also sends `X-Accel-Buffering: no`.
   - The stream sends a heartbeat every 25 s and ends with its 15-minute token, so a timeout of a minute or more is enough.
4. To upgrade, pull the new version and run the same command. `migrate` runs again before the new `web` starts.

Back up the `postgres-data` volume, for example with a nightly `pg_dump` from the `postgres` container.

## Shared hosting (standalone Node)

For a host that runs a Node app from a folder, such as cPanel's "Setup Node.js App" (Passenger) or Plesk, with PostgreSQL from the host or from Neon.

1. **Build** on your machine or in CI, as in "Building", on the same CPU architecture and OS family as the host.
2. **Upload** `apps/web/.next/standalone`, keeping its folder layout.
3. **Configure the app in the panel:**
   - Point its startup file at `apps/web/server.js` inside the uploaded folder.
   - Choose Node 22 or newer.
   - Set every setting from the table as an environment variable in the panel. The host sets `PORT`.
4. **Live updates:** use `REALTIME_DRIVER=ably`. Shared hosts usually cut long-lived connections and run several worker processes, so a `redis-sse` stream would drop and the in-process `memory` driver would miss other workers' signals.
5. **Migrations:** run `migrate:deploy` and `seed:admin` from your machine against the host's database (see "The database"). Shared hosts rarely allow shell access for it.

## Vercel with Neon and Ably

1. **Database:** create a Neon project.
   - Use its pooled connection string (`-pooler` in the host name) as `DATABASE_URL`, with `DATABASE_POOL_MAX=3`.
   - Run migrations against the direct (unpooled) URL from your machine or CI before each deploy.
2. **Realtime:** create an Ably app and give the server an API key that can publish and create tokens. Set `REALTIME_DRIVER=ably` and `ABLY_API_KEY`.
3. **Vercel project:**
   - **Root Directory:** `apps/web`.
   - **Framework:** Next.js.
   - **Install command:** `pnpm install --frozen-lockfile`.
   - **Build command:** `cd ../.. && pnpm turbo run build --filter=@waldo/web...`.
   - Vercel builds its own output; the standalone setting does no harm there.
4. **Settings:** set every setting from the table in the project's environment variables for Production, with `BETTER_AUTH_URL` as the production domain. Preview deployments need their own `BETTER_AUTH_URL` and their own database branch, or sign-in will refuse their origin.
5. **What the app relies on:**
   - Signals and buffered audit entries are sent with Next's `after()` once a response is written. Vercel keeps the function alive for them.
   - `redis-sse` is not suitable here, because functions end long requests.

## After deploying

- `GET /api/v1/health` answers `{"data":{"status":"ok",…}}`.
- Sign in as the first admin. You are asked to choose a new password, then land on `/admin/staff`.
- Open `/admin/staff` in two browsers and add a staff member in one. The other shows the new row within 3 seconds. If it does not, check the realtime settings, and the proxy's buffering under `redis-sse`.

- **Stock (EPIC-09).** The `stock` flag is off by default, and while it is off `/stock` and the recipes are hidden from admin too. Schedule `/api/cron/stock-sync` every minute with the other jobs (ARCH-006 §6; they need `CRON_SECRET`). Then, on `/admin/flags`:
  1. Switch `stock` on for the admin role only, with a role target, and leave its default off. Admin sees the stock screens, and tickets use no stock yet.
  2. Add the stock items on `/stock`, give each serve to be tracked its recipe on the menu item form, and record an opening count of every stock item. `/stock` warns while an item has never been counted.
  3. Switch the default on. Tickets use stock from then on, whoever marks them ready, and an item none of whose serves can be made sells out by itself: the next `stock-sync` run (within a minute) works it out for the whole menu, so an item with recipes and no stock entered comes off it.

  Switching it off clears only the automatic sold outs, within a minute, and keeps the stock and its history (EPIC-09/D10, D19). Until admin has saved the flag, listing `stock` in `FEATURE_FLAGS` switches its default on, so leave it out.

### Checked locally

Before release, `pnpm build` passes and the standalone server starts. `node apps/web/.next/standalone/apps/web/server.js` was started with `PORT=3200`, the end-to-end database and `REALTIME_DRIVER=redis-sse`. On it:

- `/api/v1/health` answered 200, `/sign-in` and its CSS loaded, and `/admin/staff` redirected to `/sign-in`.
- The seeded admin signed in, and `/api/realtime/token` returned an SSE token.

`pnpm test:e2e` runs against this same standalone server (`pnpm --filter @waldo/web start`, ARCH-008), so every end-to-end run checks the deployed form of the app.
