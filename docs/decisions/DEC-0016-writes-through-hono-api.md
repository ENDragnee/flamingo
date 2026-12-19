---
id: DEC-0016
title: Domain writes go through one Hono API at /api/v1, described by OpenAPI
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01, EPIC-03, EPIC-04]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0016 · Domain writes go through one Hono API at /api/v1, described by OpenAPI

## Context

The user wanted a typed client generated with hey-api, which needs an OpenAPI description. The first design used Server Actions for writes. Writes need one place for validation, authorization, idempotency, audit and the realtime signal.

## Decision

Every state change goes through `/api/v1`, a Hono app with `@hono/zod-openapi` in `@waldo/api`, mounted in Next by one catch-all route. The OpenAPI spec is generated from the zod contracts, and hey-api generates the client from it. Server Actions are not used for domain writes; Server Components read through `core` queries directly.

## Options considered

| Option                         | For                                                                      | Against                                                                            |
| ------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Hono with zod-openapi (chosen) | Spec generated from code; runs on the Web fetch API on every host; small | One more library                                                                   |
| Server Actions                 | Built into Next                                                          | No OpenAPI, so no generated client; not callable from tests or a future mobile app |
| Next Route Handlers by hand    | No dependency                                                            | OpenAPI written and kept in step by hand                                           |
| NestJS (as maya-flix)          | Familiar                                                                 | A separate server process, which shared hosting and Vercel do not suit             |

## Consequences

Only `packages/api` imports Hono (rule `hono-only-in-api`). The committed `openapi.json` and generated client are checked by `pnpm api:contract:check`.

## Source

ARCH-004; PR #1 and PR #2
