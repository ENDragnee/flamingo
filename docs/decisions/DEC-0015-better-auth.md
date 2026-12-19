---
id: DEC-0015
title: Better Auth handles staff sign-in, sessions and accounts
status: accepted
date: 2026-12-15
decided-by: user
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0015 · Better Auth handles staff sign-in, sessions and accounts

## Context

Staff sign in with email and password, with no public sign-up, sessions that end after 12 hours, and deactivation that takes effect at once.

## Decision

Better Auth, with sign-up disabled, database sessions, the cookie cache off and the admin plugin for creating, banning and resetting staff accounts.

## Options considered

| Option                                               | For                                                                                | Against                                                               |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Better Auth (chosen)                                 | Sessions, revocation, rate limiting and admin calls are ready-made; Prisma adapter | Its setting names change between versions                             |
| Own code, following the Next.js authentication guide | Smaller                                                                            | Sessions, revocation and rate limiting are ours to write and maintain |

## Consequences

The settings that meet each requirement are in EPIC-01/D2. It lives in `@waldo/auth`.

## Source

EPIC-01/D2; ARCH-006 §2
