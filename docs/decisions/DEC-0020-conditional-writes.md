---
id: DEC-0020
title: Conflicting actions use conditional writes
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01, EPIC-02, EPIC-03]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0020 · Conflicting actions use conditional writes

## Context

Two people can act on the same record at once: two cashiers approving one round, two admins editing one menu item.

## Decision

A state change is an update that names the expected state (`… WHERE id = $1 AND status = 'pending'`); whole-record edits carry a `version` number. When no row changes, the action fails with `record_changed` and the message "This record was already handled".

## Options considered

| Option                      | For                                           | Against                                           |
| --------------------------- | --------------------------------------------- | ------------------------------------------------- |
| Conditional writes (chosen) | No locks held; the loser gets a clear message | Every state change must state its expected state  |
| Row locks                   | Serialises the two actions                    | The second action still needs a meaningful answer |
| Last write wins             | Simplest                                      | Silent lost updates                               |

## Consequences

`conditionalUpdate()` in `@waldo/db`. Epic 1 adds the helper; later epics reuse it.

## Source

EPIC-01/D7; ARCH-004 §1
