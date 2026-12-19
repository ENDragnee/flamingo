---
id: DEC-0014
title: PostgreSQL is the database, with Prisma 7
status: accepted
date: 2026-12-15
decided-by: user
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0014 · PostgreSQL is the database, with Prisma 7

## Context

Money needs safe transactions, conflicting actions need row locks, and the audit log must be append-only, which needs triggers and database roles. The first design chose Drizzle; the user uses Prisma in other projects, and Prisma 7 removed the Rust engine that was the main objection.

## Decision

PostgreSQL with Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`). Rules Prisma cannot express (partial unique indexes, exclusion constraints, triggers) are added by hand to migrations created with `--create-only`.

## Options considered

| Option            | For                                                                              | Against                                                         |
| ----------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Prisma 7 (chosen) | The user's other projects use it; reviewable SQL migrations; Better Auth adapter | Hand-written SQL for some constraints                           |
| Drizzle           | Lighter; used by maya-flix's `db` package                                        | Not the user's choice for this project                          |
| SQLite            | No server                                                                        | Weak with many concurrent writers; no roles-plus-triggers setup |

## Consequences

Only `@waldo/db`, `packages/core/src/*/infrastructure` and `@waldo/auth` import Prisma (dependency-cruiser rule `only-db-imports-prisma`). On Vercel, a pooled managed Postgres URL.

## Source

EPIC-01/D1; ARCH-006 §1; `packages/db/`
