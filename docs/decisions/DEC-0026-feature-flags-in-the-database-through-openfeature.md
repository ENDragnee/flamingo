---
id: DEC-0026
title: Feature flags are stored in the database and read through OpenFeature
status: accepted
date: 2026-12-19
decided-by: user (chose the maya-flix design for `@waldo/feature-flags`)
epics: [EPIC-01, EPIC-09]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0026 · Feature flags are stored in the database and read through OpenFeature

## Context

ARCH-005 had flags as a deploy-time list in `FEATURE_FLAGS`. EPIC-09 (stock) is switched on by a flag, and a venue may want to try it with the bar before the kitchen, or turn it off during a stock-take, without a redeploy. maya-flix's `@etm/feature-flags` already does this.

## Decision

- **`@waldo/feature-flags`** is generic: a pure boolean evaluation (a disabled flag or one outside its window answers its default; else a user target, else a role target, else the default), an OpenFeature server provider over the app's resolver, and an OpenFeature web provider over the evaluated flags.
- **Flamingo declares its flags** in `@waldo/contracts` (`FEATURE_FLAGS`) with a default. `FEATURE_FLAGS` in env turns a default on for one deployment.
- **Admin stores a flag** in the `FeatureFlag` table, with role or user targets in `FeatureFlagTarget` and an optional window. A stored flag wins over the defaults.
- **Flags join authorization:** the guard evaluates the caller's flags when it authenticates, and a capability whose flag is off for that caller is refused and hidden (ARCH-005).

## Options considered

| Option                                      | For                                                                                 | Against                                       |
| ------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------- |
| Database flags through OpenFeature (chosen) | No redeploy; per role or user; a hosted flag service can replace the resolver later | A table, a store and an admin screen to build |
| Database flags, plain `isEnabled()`         | Same behaviour, no OpenFeature dependency                                           | Callers tied to our API                       |
| Env list only                               | Smallest                                                                            | A redeploy per change; all or nothing         |

## Consequences

- Each authenticated request reads the declared flags (one query per flag today). With few flags that is cheap; a cache comes when it is not.
- Turning a flag off refuses its capabilities on the next request; screens follow when the browser reloads its flags.
- Flag changes are audited as `feature-flag.changed`.

## Source

ARCH-006 §9; `packages/feature-flags/`, `packages/db/src/feature-flag-store.ts`, `apps/web/src/server/feature-flags.ts`.
