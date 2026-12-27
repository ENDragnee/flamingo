# Flamingo

pnpm + Turborepo monorepo for one venue's bar, lounge, kitchen and inn.

## Finding things

- Start at `docs/README.md` (where each kind of document lives and the ID scheme) and `STATUS.md` (what is in progress, open questions).
- What can start next: `pnpm docs:next`; a feature's brief (open tasks, dependencies, cited IDs): `pnpm docs:next FEATURE-NNMM`. Add `--track backend` or `--track frontend` for one side's work; every task is tagged `[backend]`, `[frontend]` or `[shared]`. Dependencies are `Depends on:` lines in `tasks.md` and `depends:` in an epic's `README.md` (`docs/README.md`, "Tracking features").
- Look up any ID with `pnpm docs <ID>`; it prints the file and line. Search titles with `pnpm docs <words>`. `docs/INDEX.md` and `docs/FEATURES.md` are large generated lists: query them through `pnpm docs` and `pnpm docs:next` rather than reading them whole.
- IDs: `EPIC-NN` is an OpenSpec change in `openspec/changes/add-*`; `FEATURE-NNMM` is task group MM in its `tasks.md`; `EPIC-NN/Dn` is a decision in its `design.md`; `DEC-NNNN` is a decision in `docs/decisions/`; `ARCH-NNN` is a document in `docs/architecture/` (cite sections as `ARCH-006 §8`); `Q-NN` is an open question in `STATUS.md`.
- When a document depends on another, cite its ID. Do not restate it.

## Code

- `apps/web`: the one deployable (Next.js). Its own `AGENTS.md` holds the Next.js rules that `next dev` keeps up to date; read it before touching the app. Frontend conventions (feature slices in `components/`, `hooks/`, `view-models/`; client components; tests) are ARCH-007 §1. Screens follow the v4 prototype (DEC-0031).
- `packages/*`: `@waldo/*` libraries, reusable outside Flamingo, so they take app values as parameters and hold no Flamingo defaults (DEC-0023). Layer rules are in `.dependency-cruiser.cjs` (ARCH-002 §2). `docs/mappings/packages.md` lists every package.

## Running it locally

Setup, the databases, a staff account to sign in with, the tests, and fixes for known problems (a stale Turbopack dev cache, a missing `.env`, Playwright's browser): `docs/local-development.md`. Check its Troubleshooting table before debugging an environment problem.

## Keeping docs right

- A decision that reaches past one epic is a new DEC (`pnpm docs:new dec "…"`). Accepted decisions are never edited; a new DEC supersedes them.
- An epic's `Dn` is not rewritten once building starts: add an **Amendments** item under it with date and source. Cross-cutting work bigger than one DEC gets its own epic (DEC-0040).
- When code changes what an ARCH document says, correct the document in the same change and update its `updated` date.
- Progress goes in `STATUS.md` and the `tasks.md` checkboxes, nowhere else. A new task group is headed `## n. FEATURE-NNMM · Title`, followed by its `Depends on:` line; each task carries its track.
- After changing documents, run `pnpm docs:index`.

Before committing run `pnpm format:check`, `pnpm lint`, `pnpm lint:depcruise`, `pnpm lint:layers`, `pnpm syncpack:lint`, `pnpm typecheck`, `pnpm test` and `pnpm docs:check`. CI runs the same checks, the API contract and the end-to-end tests on every pull request and on `main` (ARCH-002 §3.6).
