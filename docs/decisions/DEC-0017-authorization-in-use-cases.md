---
id: DEC-0017
title: Authorization is checked inside each use case, from one capability map
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0017 · Authorization is checked inside each use case, from one capability map

## Context

Pages, API routes, webhooks and cron jobs all start actions. A check in the route or the page can be skipped by another entry point. Navigation and server checks must not disagree about what a role may do.

## Decision

Every use case in `@waldo/core` checks the actor's capability before it reads input. `@waldo/capabilities` (`CAPABILITY_CATALOG` and `ROLE_GRANTS`) maps each role to its actions and screens, and both the navigation and the checks read from it. The proxy only redirects when there is no session cookie and is never trusted.

## Options considered

| Option                                  | For                                                           | Against                                      |
| --------------------------------------- | ------------------------------------------------------------- | -------------------------------------------- |
| Check in the use case, one map (chosen) | No entry point can skip it; one source for screens and checks | Every use case takes an actor                |
| Check in routes and pages               | Familiar                                                      | Each new entry point must remember the check |

## Consequences

API requests read the session from the database each time, so deactivation is current. Changes the first design's `permissions.ts` and `dal.ts` (EPIC-01/D3).

## Source

EPIC-01/D3; ARCH-005
