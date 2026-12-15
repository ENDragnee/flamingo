# Flamingo

Venue system for a restaurant, bar, lounge and small inn: table service, bar and kitchen stations, cashier, rooms and front desk.

- Architecture: [docs/architecture/README.md](docs/architecture/README.md)
- Data model: [docs/architecture/data-model.md](docs/architecture/data-model.md)
- Requirements and roadmap: [openspec/roadmap.md](openspec/roadmap.md)

## Getting started

Needs Node 22+ and pnpm 12.

```bash
pnpm install
pnpm dev
```

The app runs at http://localhost:3000.

## Commands

| Command                                           | What it does                                                                |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm build`                         | Turbo: build packages, then run or build `apps/web`                         |
| `pnpm typecheck` / `pnpm test`                    | Turbo, across every package                                                 |
| `pnpm lint` / `pnpm format` / `pnpm format:check` | oxlint and oxfmt (double quotes)                                            |
| `pnpm lint:depcruise`                             | Layer rules (architecture §4)                                               |
| `pnpm syncpack:lint`                              | Dependency versions agree across packages                                   |
| `pnpm api:contract` / `pnpm api:contract:check`   | Regenerate `openapi.json` and the hey-api client, or check they are current |
