# Flamingo

Venue system for a restaurant, bar, lounge and small inn: table service, bar and kitchen stations, cashier, rooms and front desk.

- Documentation map and ID scheme: [docs/README.md](docs/README.md); every ID: [docs/INDEX.md](docs/INDEX.md)
- What is happening now: [STATUS.md](STATUS.md)
- Architecture: [docs/architecture/](docs/architecture/README.md); decisions: [docs/decisions/](docs/decisions/)
- Requirements and roadmap: [openspec/roadmap.md](openspec/roadmap.md)

## Getting started

Needs Node 22+, pnpm 12 and Docker.

```bash
pnpm install
cp .env.example .env        # then fill in BETTER_AUTH_SECRET and ABLY_API_KEY
docker compose up -d        # Postgres 18 (dev 5434, tests 5435) and Redis
pnpm db:migrate
pnpm dev
```

The app runs at http://localhost:3000. It refuses to start, and lists what to fix, when a setting
in `.env` is missing or malformed. On NixOS, see `packages/db/README.md` for the Prisma engine
settings to export first.

## Commands

| Command                                           | What it does                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build`                         | Turbo: build packages, then run or build `apps/web`                         |
| `pnpm typecheck` / `pnpm test`                    | Turbo, across every package (database tests need `postgres-test` running)   |
| `pnpm test:e2e`                                   | Build the app, then Playwright at phone, tablet and desktop widths          |
| `pnpm db:generate` / `pnpm db:migrate`            | Prisma client, and `prisma migrate dev` against `DATABASE_URL`              |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | oxlint and oxfmt (double quotes)                                            |
| `pnpm lint:depcruise`                             | Layer rules (ARCH-002 §2)                                                   |
| `pnpm syncpack:lint`                              | Dependency versions agree across packages                                   |
| `pnpm api:contract` / `pnpm api:contract:check`   | Regenerate `openapi.json` and the hey-api client, or check they are current |
