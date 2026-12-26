---
id: DEC-0039
title: Realtime signals go through an outbox, and a person's own topic carries the record
status: accepted
date: 2026-12-26
decided-by: user ("Make sure that you are leveraging redis for its pub sub, fast access, and caching", 2026-12-26; proposed pushing calls and notifications through Redis with an outbox, and approved the plan that keeps the outbox in Postgres, 2026-12-26)
epics: [EPIC-01, EPIC-02, EPIC-03]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0039 · Realtime signals go through an outbox, and a person's own topic carries the record

## Context

Signals were added to `ctx.events` once `withTx` had returned and sent after the response with Next's `after()`, so a crash, a frozen function or a transport outage between the commit and the publish lost them; screens caught up only on reconnect. Every signal was `{ type, id }`, so each `notification.changed` made the inbox refetch `GET /api/v1/notifications`: a database read per signal, and more latency for calls and notifications. This extends DEC-0019's signals-then-refetch rule.

## Decision

Use cases add signals inside the write's transaction. The app writes them to `OutboxMessage` (one row per transaction) through a `beforeCommit` hook of `withTx`, sends them once the transaction has committed and marks them sent. A per-minute `outbox` cron job sends again what is still unsent after 30 seconds (`FOR UPDATE SKIP LOCKED`), gives up after an hour and deletes sent rows after 24 hours. The outbox is in Postgres and works with every realtime driver, with or without Redis. On a person's own `user:{id}` topic, `notification.changed` carries the notification (or `dismissed: true`) and `call.changed` carries the call; shared topics (`floor`, `cashier`, the stations) carry `{ type, id }` only, which `signalFor` enforces in the collector.

## Options considered

| Option                                         | For                                                                                    | Against                                                      |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Postgres outbox, payload on own topic (chosen) | Nothing lost between commit and publish; no refetch for the inbox; works on every host | One more insert and update per write; delivery at least once |
| Publish after commit only (before)             | No extra writes                                                                        | A crash loses the signal                                     |
| Outbox in Redis (a stream)                     | No database write                                                                      | Redis is optional and never the source of truth (DEC-0037)   |
| Payloads on every topic                        | No refetch anywhere                                                                    | Everyone on a shared topic would see each record             |

## Consequences

- Delivery is at least once: a signal can arrive twice or late, so clients apply signals idempotently. A plain signal costs at most one extra (merged) refetch; the client's `applyLivePayload` upserts records by id and remembers dismissals, so a late copy cannot bring one back. Reconnect still refetches.
- The rule inside a use case is: write, add signals (inside the transaction), clear caches after the commit (`ctx.cache`, awaited before the answer), publish after the response. `withTx` skips every hook when the callback throws or returns a refusal, so a refusal sends nothing. `withTx` awaits async after-commit hooks.
- The inbox's database reads drop twice over: open screens apply the payload, and reloads read the Redis inbox cache (`cache:inbox:{userId}`, 60 seconds) when Redis is on.
- Outbox rows and Ably messages now hold notification text, kept up to 24 hours in the outbox.
- A listen token lasts up to 15 minutes, so a person deactivated in that window can still receive a notification's text on an open screen. Deactivation unassigns their tables (FEATURE-0207), which stops table-call notifications, but `ticket_ready` and `round_rejected` still go to the owner of each open bill until the bills are moved.
