---
id: DEC-0038
title: Idempotency keys are kept in Redis when it is on, in Postgres otherwise
status: accepted
date: 2026-12-26
decided-by: user ("Make sure that you are leveraging redis for its pub sub, fast access, and caching", 2026-12-26; chose to move idempotency into Redis, 2026-12-26)
epics: [EPIC-03, EPIC-04, EPIC-08]
answers: —
supersedes: [DEC-0036]
superseded-by: []
---

# DEC-0038 · Idempotency keys are kept in Redis when it is on, in Postgres otherwise

## Context

DEC-0036 kept every first answer to a write sent with an `Idempotency-Key` in the `IdempotencyKey` table, so replay works on hosts without Redis, at the cost of a database write for every keyed request. With `REDIS_ENABLED` (DEC-0037), Redis can take that load where it exists. DEC-0036's `decided-by` line credits the user with words that were the coordinator's brief to a session, not the user's; this decision credits the user's own request.

## Decision

With `REDIS_ENABLED=true`, `idempotent()` keeps the first answer for 24 hours in Redis under `idempotency:{sha256(callerId, key)}`: `SET NX PX` claims it, and Lua scripts take over an expired or abandoned claim, store the answer and release it. The expiry, the 60-second stale rule and the 422 on a different request are DEC-0036's, judged on the app's clock. When Redis is off, or cannot answer a claim, that request uses the `IdempotencyKey` table as before.

## Options considered

| Option                                      | For                                                                  | Against                                   |
| ------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| Redis first, the table as fallback (chosen) | No database write per keyed request with Redis; replay on every host | Two stores to keep in step                |
| Postgres only (DEC-0036)                    | One store                                                            | A write per keyed request                 |
| Redis only                                  | One store, free expiry                                               | No replay on hosts without Redis          |
| Redis first, 503 while Redis is down        | One store per deployment                                             | Refuses a waiter's retry during an outage |

## Consequences

- Replay works on every host. The `IdempotencyKey` table and the daily `cleanup` delete stay; with Redis on, the table holds only requests Redis could not take.
- A retry whose first try fell on the other side of a Redis outage, or of a change to `REDIS_ENABLED`, can run again.
- The `idempotency:*` key space is in use (ARCH-006 §4). One shared store test suite runs against the in-memory, Postgres and Redis stores.
