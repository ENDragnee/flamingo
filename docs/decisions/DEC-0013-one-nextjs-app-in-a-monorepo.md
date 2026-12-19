---
id: DEC-0013
title: Flamingo is one Next.js app in a pnpm and Turborepo monorepo
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0013 · Flamingo is one Next.js app in a pnpm and Turborepo monorepo

## Context

One venue with seven staff roles needs one system. Hosting is undecided (a VPS, Yegara shared hosting or Vercel). The user wanted modules reusable in other projects, as in maya-flix. The first design was a single Next.js app with server code under `src/server/`.

## Decision

Flamingo is a modular monolith: one deployable, `apps/web` (Next.js), in a pnpm and Turborepo monorepo whose libraries live in `packages/*`. The API is not a separate app; it is mounted inside the Next app.

## Options considered

| Option                              | For                                                                                              | Against                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| One app, monorepo packages (chosen) | One deploy on any host, including Vercel; boundaries enforced between packages; modules reusable | Packages must build before the app                                        |
| Separate API and web apps           | Can scale apart                                                                                  | Two deploys and CORS for one venue; shared hosting cannot run both easily |
| Single app, no packages             | Least setup                                                                                      | Nothing reusable, and no enforced boundaries                              |

## Consequences

Builds run through turbo so packages build first. Layer rules are checked by dependency-cruiser (ARCH-002 §2).

## Source

ARCH-001, ARCH-002; PR #1 and PR #2
