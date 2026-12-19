---
id: DEC-0023
title: Reusable packages use the @waldo scope and hold no Flamingo defaults
status: accepted
date: 2026-12-15
decided-by: user
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0023 · Reusable packages use the @waldo scope and hold no Flamingo defaults

## Context

The libraries in `packages/*` are meant to be reused in other projects. Naming them after Flamingo, or baking Flamingo values into them, would tie them to this venue.

## Decision

Packages are named `@waldo/*`, a generic name. The project, the root package and the venue stay `flamingo`. A reusable package takes app-specific values (Redis key prefix, time zone, API title) as parameters, with no Flamingo defaults; Flamingo's values live in `apps/web` and its scripts.

## Options considered

| Option                                  | For                                          | Against                            |
| --------------------------------------- | -------------------------------------------- | ---------------------------------- |
| @waldo scope, values passed in (chosen) | Packages drop into another project unchanged | Each app supplies its own settings |
| @flamingo scope                         | Obvious here                                 | Wrong name everywhere else         |

## Consequences

For example, `REDIS_KEY_PREFIX` and `VENUE_TIME_ZONE` are app settings (ARCH-006 §8).

## Source

PR #2
