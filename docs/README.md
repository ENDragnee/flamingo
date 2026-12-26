# Flamingo documentation

Every document has one home and every numbered thing has one ID. To find something, run `pnpm docs <ID or words>` or open [INDEX.md](INDEX.md), the generated list of every ID.

```bash
pnpm docs DEC-0002          # one entry: title, status, file:line
pnpm docs EPIC-03/D5        # a design decision inside an epic
pnpm docs conditional       # words in titles
```

## Where things live

| What                                                                     | Where                                                                                                             | ID                        |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------------------- |
| What is happening now: active epic, blockers, open questions             | [`STATUS.md`](../STATUS.md)                                                                                       | `Q-NN` for open questions |
| Product brief and principles                                             | [`vision.md`](vision.md)                                                                                          | —                         |
| Epics: why, what and the requirements                                    | [`openspec/changes/add-*/`](../openspec/changes/), build order in [`openspec/roadmap.md`](../openspec/roadmap.md) | `EPIC-NN`                 |
| Features: one task group of an epic                                      | the epic's `tasks.md`, as `## n. FEATURE-NNMM · Title`                                                            | `FEATURE-NNMM`            |
| Epic design decisions: choices inside one epic                           | the epic's `design.md`, as `### Dn. Title`                                                                        | `EPIC-NN/Dn`              |
| Decisions that reach past one epic: product rules, technology, structure | [`decisions/`](decisions/)                                                                                        | `DEC-NNNN`                |
| Architecture: how the system is built                                    | [`architecture/`](architecture/)                                                                                  | `ARCH-NNN`                |
| Requirements of shipped capabilities                                     | [`openspec/specs/`](../openspec/specs/) (filled by `openspec archive`)                                            | —                         |
| Built capabilities: behaviour and code map                               | [`features/`](features/)                                                                                          | —                         |
| Recipes for a kind of change                                             | [`patterns/`](patterns/)                                                                                          | —                         |
| Packages and what each is for                                            | [`mappings/packages.md`](mappings/packages.md)                                                                    | —                         |
| Templates                                                                | [`templates/`](templates/)                                                                                        | —                         |
| Source brief and prototypes                                              | [`idea-board/`](../idea-board/)                                                                                   | —                         |
| Running the app and tests locally, and fixes for known problems          | [`local-development.md`](local-development.md)                                                                    | —                         |

## IDs

- **`EPIC-NN`** is one OpenSpec change. The number is the epic's place in the roadmap and is written in the change's `README.md` frontmatter (`id: EPIC-01`). It never changes, even after the change is archived.
- **`FEATURE-NNMM`** is task group `MM` of epic `NN`: `FEATURE-0103` is group 3 of `add-staff-access`. Group 0 is `FEATURE-0100`.
- **`EPIC-NN/Dn`** is decision `Dn` in that epic's `design.md`. It stays there because it only matters inside the epic.
- **`DEC-NNNN`** is numbered across the whole repository, one file each. A decision becomes a DEC when more than one epic depends on it, when it picks a technology or a structure, or when it is a product rule the user set.
- **`ARCH-NNN`** is one architecture document. Cite a section as `ARCH-006 §8`.
- **`Q-NN`** is an open question in `STATUS.md`. Once answered, the answer becomes a DEC (its `answers` field keeps the Q number) and the row goes. Q numbers are not reused.

Write an ID wherever a document depends on another. `pnpm docs:check` fails on any ID that does not exist.

## Rules

- **Status lives in `STATUS.md`** and in the checkboxes of each `tasks.md`. Other documents describe, they do not track progress.
- **Decisions are not rewritten.** A changed decision is a new DEC that supersedes the old one, and both name each other.
- **Architecture follows the code.** When a change makes an ARCH document wrong, the same change corrects it and moves its `updated` date.
- **No restating.** Link the source section instead of copying it, so there is one version to keep right.
- **Generated files are generated.** `docs/INDEX.md` and `docs/FEATURES.md` come from `pnpm docs:index`.

## Commands

| Command                      | Does                                                                                                                                             |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm docs <ID or words>`    | Prints the matching entries with their file and line                                                                                             |
| `pnpm docs:new dec "Title"`  | Creates `docs/decisions/DEC-NNNN-<slug>.md` with the next number                                                                                 |
| `pnpm docs:new arch "Title"` | Creates `docs/architecture/ARCH-NNN-<slug>.md` with the next number                                                                              |
| `pnpm docs:index`            | Rewrites `docs/INDEX.md`                                                                                                                         |
| `pnpm docs:check`            | Fails on a missing or duplicate ID, a broken link, a bad heading or frontmatter, a package missing from `mappings/packages.md`, or a stale index |
| `pnpm docs:graph [ID]`       | Prints every epic and feature with its state, what it needs and what it blocks; with an ID, the chain above and below it                         |
| `pnpm docs:next [FEATURE]`   | Lists features in progress, ready and blocked; with a feature, prints its brief for a session (exits 2 when blocked)                             |
| `pnpm board`                 | Serves a live board on `localhost:9001`: the same documents plus pull requests, branches and what reached `main` (ARCH-010)                      |

## Tracking features

Dependencies are declared where the work is, and states are worked out from the checkboxes, so nothing new has to be kept up to date by hand.

- **A feature's dependencies** are one line right under its heading in `tasks.md`: `Depends on: FEATURE-0102, FEATURE-0108 (8.1–8.3).` Task numbers in brackets mean only those tasks must be done. A feature without the line depends on nothing inside its epic.
- **An epic's dependencies** are `depends: [EPIC-01, EPIC-02]` in its `README.md` frontmatter. Every feature of the epic waits for them, so a feature lists only what it needs inside or beyond that.
- **Tracks:** every task names who does it, right after its number: `- [ ] 2.3 [backend] …`, `[frontend]` or `[shared]` (both, such as the final all-green run). Backend is data, use cases, API routes and jobs; frontend is screens, components and browser behaviour. A task that needs both is split in two, the frontend half added at the end of its group with the next number, so backend and frontend can be built side by side.
- **States:** `done` (every task ticked, or the epic archived), `active` (some ticked), `ready` (none ticked and everything it depends on done), `blocked` (none ticked and something it depends on not done) and `planned` (an epic with no `tasks.md` yet).
- **A track's view:** `--track backend` or `--track frontend` on `pnpm docs:next` (or `DOCS_TRACK=backend` in your shell) counts and lists only that track's tasks and shared ones. Backend work waits only for the backend tasks of what it depends on; frontend work waits for the backend and frontend tasks of what it depends on, since it uses both. A feature's own backend is not a blocker for its frontend (build against the contract in `@waldo/contracts`); the view shows how far it is. The board has the same switch.
- **Views:** `pnpm docs:graph`, `pnpm docs:next` and the live `pnpm board` (ARCH-010), plus the generated [FEATURES.md](FEATURES.md) (Mermaid) and the State, Depends on and Blocks columns in [INDEX.md](INDEX.md).
- **Picking one up:** `pnpm docs:next FEATURE-NNMM` prints the open tasks, what it depends on and blocks, and every ID its tasks cite with file and line; hand that to the session doing the work.
- `pnpm docs:check` fails on a task without a track, an unknown ID or task number in a dependency, an epic depending on a feature, a feature depending on its own epic, and any cycle.

## Lifecycle

1. **New epic:** `openspec new change add-<name>`, then give its `README.md` the next `EPIC-NN` in frontmatter and add it to `openspec/roadmap.md`. Work that changes more than one epic or the platform and is bigger than one DEC is an epic too, even when it was built first; then its tasks are ticked as written (DEC-0040, EPIC-10).
2. **Picked up for build:** write `design.md` (decisions as `### Dn.`) and `tasks.md` (groups as `## n. FEATURE-NNMM · Title`, each with its `Depends on:` line, and each task with its track). A decision that reaches past the epic is written as a DEC instead and linked from the design.
   Once building starts, a `Dn`'s text is kept as approved: a change goes under it as an **Amendments** list, each item headed with its date and source (DEC, feature, pull request), and the amendment holds where they differ (DEC-0040). Only a change that alters nothing, such as a typo or a link, is edited in place.
3. **While building:** tick tasks, update `STATUS.md`, correct the ARCH documents the work changes, and add a pattern the second time a kind of change is made.
4. **Shipped:** `openspec archive add-<name>` moves its requirements into `openspec/specs/`. Write `docs/features/<capability>/README.md` for each capability it shipped, from [`templates/CAPABILITY.md`](templates/CAPABILITY.md).
