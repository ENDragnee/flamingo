---
id: DEC-0032
title: A live project board in Python replaces the generated one
status: accepted
date: 2026-12-26
decided-by: proposed by Claude, accepted by the user with the generated board retired (PR #30)
epics: []
answers: —
supersedes: []
superseded-by: []
---

# DEC-0032 · A live project board in Python replaces the generated one

## Context

`pnpm docs:board` wrote a static page of epics, features and task lists from the documents. It knew nothing of pull requests, branches or what has reached `main`, and had to be run again to change. The owner's other project has a live board that adds those: pull requests as stacks, branches being worked on, merges that never reached `main`, and the questions waiting for an answer. It is written in Python with the standard library only, reads GitHub through `gh`, and was built around GitHub issues, which Flamingo does not use.

## Decision

We bring that board in as `pnpm board` in `scripts/board/`, keep it in Python, and retire `pnpm docs:board`. The board reads the documents through `scripts/docs` (`node scripts/docs/cli.mjs json`), so it and `pnpm docs:next` share one parser. Its tests run in `pnpm test`. How it works is ARCH-010.

## Options considered

| Option                                               | For                                                                          | Against                                                                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Live Python board, replacing `docs:board` (chosen)   | The pull-request, stack and "on main" rules arrive tested; one board to keep | A second language in the repository's tooling; the board needs `gh` and a network                                                   |
| Live Python board beside `docs:board`                | A board that works offline and without a `gh` login                          | Two boards to keep, showing the same documents                                                                                      |
| Rewrite the live parts in Node inside `scripts/docs` | One language                                                                 | Rewrites and re-tests rules that already work, for no change in what is shown                                                       |
| No live board                                        | Nothing new to keep                                                          | Pull requests merged into one another, such as those that reached `main` only with #28, are found by reading GitHub and git by hand |

## Consequences

- `pnpm board` needs Python 3.9 or later, git, Node and `gh` signed in. Offline, `pnpm docs:next` and `pnpm docs:graph` still show states and dependencies.
- `pnpm test` runs `pnpm test:board`, so running the tests needs Python 3.9 or later.
- A change to how documents are written is made once, in `scripts/docs`; the board picks it up through the export.
