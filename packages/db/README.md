# @waldo/db

Prisma 7 schema, migrations and the database client (ARCH-006 §1).

- `prisma-client` generator (ESM) writing to `src/generated/prisma` (git-ignored; `pnpm db:generate`
  recreates it, and turbo runs it before `build` and `typecheck`).
- `@prisma/adapter-pg` over a `pg` pool: no Rust query engine at runtime.
- Multi-file schema in `prisma/schema/`, configured by `prisma.config.ts`. The model behind it is
  described in `docs/architecture/ARCH-009-data-model.md`.

Only this package, `packages/core/src/*/infrastructure` and `packages/auth` may import Prisma
(dependency-cruiser rule `only-db-imports-prisma`). Everyone else imports `@waldo/db`.

## API

| Export                                             | What it does                                                                                                                        |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `createDb({ url, poolMax })`                       | Prisma client over a `pg` pool. Takes settings from the caller (the app's validated env), never `process.env`.                      |
| `withTx(db, fn, options)`                          | One interactive transaction: commits when `fn` returns, rolls back when it throws.                                                  |
| `conditionalUpdate(tx.model, { where, data })`     | One `UPDATE … WHERE <expected state>`. Returns `RECORD_CHANGED` ("This record was already handled") when no row matched (DEC-0020). |
| `versionedUpdate(tx.model, { id, version, data })` | The same for whole-record edits: matches on `version` and bumps it.                                                                 |
| `seedFirstAdmin(db, { name, email, password, … })` | The first admin account, with a temporary password; does nothing once an admin exists. `pnpm seed:admin` calls it.                  |
| Model types, enums, `Prisma`                       | Re-exported from the generated client.                                                                                              |

## Scripts

From the repository root:

```bash
docker compose up -d   # postgres (5434), postgres-test (5435), redis (6379)
pnpm db:generate       # prisma generate
pnpm db:migrate        # prisma migrate dev against DATABASE_URL
```

`prisma.config.ts` reads `DATABASE_URL` from the same layered `.env` files the app reads (repository
root, then this package), and a real environment variable wins over both.

## Writing a migration with hand-written SQL

Prisma cannot express partial unique indexes, exclusion constraints, CHECKs or triggers. For those:

```bash
pnpm --filter @waldo/db migrate:create --name <name>   # prisma migrate dev --create-only
# edit prisma/migrations/<timestamp>_<name>/migration.sql, then
pnpm db:migrate
```

The first migration (`*_init`) ends with the constraints and triggers added this way (listed in
ARCH-009 §5). After editing, check that the schema and migrations still agree (no output but
`-- This is an empty migration.`):

```bash
cd packages/db
pnpm exec prisma migrate diff --config prisma.config.ts \
  --from-config-datasource --to-schema prisma/schema --script
```

`migrate diff` printed nothing at all until it was given `--config`.

## NixOS

Prisma cannot download its schema engine on NixOS (there is no `linux-nixos` build), so even
`prisma generate` fails with "Failed to fetch sha256 checksum". Export these in the shell (or a
direnv `.envrc`) before any Prisma command, `pnpm db:generate` and `pnpm build` included. Turbo
passes `PRISMA_*` variables through to the `generate` task:

```bash
export PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1
export PRISMA_SCHEMA_ENGINE_BINARY=/nix/store/<hash>-prisma-engines_7-7.10.1/bin/schema-engine
```

The engine version must match the `prisma` version in `package.json` (7.10.1).
