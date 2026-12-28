---
id: DEC-0036
title: Idempotency keys are stored in Postgres, not Redis
status: superseded
date: 2026-12-26
decided-by: user (EPIC-03 build plan: "storage needs a table, with an expiry", 2026-12-26)
epics: [EPIC-03, EPIC-04, EPIC-08]
answers: —
supersedes: []
superseded-by: [DEC-0038]
---

# DEC-0036 · Idempotency keys are stored in Postgres, not Redis

## Context

ARCH-004 and ARCH-006 §4 planned to keep replayable answers for `Idempotency-Key` in Redis for 24 hours, and to do without replay when Redis is not configured. Redis is optional (shared hosting has none), so on those hosts a waiter's retry over weak Wi-Fi would get "This record was already handled" instead of the first answer. EPIC-03/D9 needs replay on every host.

## Decision

The API stores the first answer to a write sent with an `Idempotency-Key` in the `IdempotencyKey` table, keyed by caller and key, for 24 hours. A route opts in with `idempotent()` from `@waldo/api`; the store is `createIdempotencyStore(db)` from `@waldo/db`.

## Options considered

| Option                  | For                                                    | Against                                                |
| ----------------------- | ------------------------------------------------------ | ------------------------------------------------------ |
| Postgres table (chosen) | Works on every host; one row per write sent with a key | A write per keyed request; expired rows need a cleanup |
| Redis with expiry       | Expiry is free; no load on the database                | No replay at all on hosts without Redis                |

## Consequences

- Replay works the same with or without Redis. The `idem:*` Redis key space is not used.
- The daily `cleanup` job deletes expired rows (ARCH-006 §6); until it runs, an expired row is replaced when its key is used again.
- A repeat with the same key but a different method, path or body is refused, and a repeat while the first request is still running gets `conflict`.
