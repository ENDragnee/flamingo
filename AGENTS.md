# Flamingo

pnpm + Turborepo monorepo. Architecture and data model: `docs/architecture/`. Requirements: `openspec/` (each epic is a change in `openspec/changes/add-*`).

- `apps/web`: the one deployable (Next.js). Its own `AGENTS.md` holds the Next.js rules that `next dev` keeps up to date; read it before touching the app.
- `packages/*`: `@waldo/*` libraries. Layer rules are in `.dependency-cruiser.cjs` (architecture §4).

Before committing run `pnpm format:check`, `pnpm lint`, `pnpm lint:depcruise`, `pnpm syncpack:lint`, `pnpm typecheck` and `pnpm test`.
