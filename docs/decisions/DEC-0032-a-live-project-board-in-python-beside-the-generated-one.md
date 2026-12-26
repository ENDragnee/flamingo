---
id: DEC-0032
title: A live project board in Python beside the generated one
status: proposed
date: 2026-12-26
decided-by: proposed by Claude when asked to bring the project board of another project into Flamingo
epics: []
answers: —
supersedes: []
superseded-by: []
---

# DEC-0032 · A live project board in Python beside the generated one

## Context

`pnpm docs:board` writes a static page of epics, features and task lists from the documents. It knows nothing of pull requests, branches or what has reached `main`, and has to be run again to change. The owner's other project has a live board (`pnpm board`) that adds those: pull requests as stacks, branches being worked on, merges that never reached `main`, and the questions waiting for an answer. It is written in Python with the standard library only, reads GitHub through `gh`, and was built around GitHub issues, which Flamingo does not use.

## Decision

We bring that board in as `pnpm board` in `scripts/board/`, keep it in Python, and keep `pnpm docs:board` beside it. The board reads the documents through `scripts/docs` (`node scripts/docs/cli.mjs json`), so both boards and `pnpm docs:next` share one parser. How it works is ARCH-010.

## Options considered

| Option                                                             | For                                                                                    | Against                                                                                                                             |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Live Python board beside `docs:board`, sharing its parser (chosen) | The pull-request, stack and "on main" rules arrive tested; nothing to install or build | A second language in the repository's tooling; two boards to keep                                                                   |
| Live board that replaces `docs:board`                              | One board                                                                              | `docs:board` needs no `gh` login and no network, and its single file can be sent to someone; that would be lost                     |
| Rewrite the live parts in Node inside `scripts/docs`               | One language                                                                           | Rewrites and re-tests rules that already work, for no change in what the board shows                                                |
| No live board                                                      | Nothing new to keep                                                                    | Pull requests merged into one another, such as those that reached `main` only with #28, are found by reading GitHub and git by hand |

## Consequences

- `pnpm board` needs Python 3.9 or later, git, Node and `gh` signed in; `pnpm docs:board` keeps working without them.
- `pnpm test:board` is separate from `pnpm test` and from the checks in `AGENTS.md`, because it needs Python. Adding it to those is a later choice.
- A change to how documents are written is made once, in `scripts/docs`; the board picks it up through the export.
- If `docs:board` is later retired, a new DEC supersedes this one.
