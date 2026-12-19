---
id: DEC-0019
title: Live updates are change signals sent through Ably, and screens refetch
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01, EPIC-03, EPIC-06]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0019 · Live updates are change signals sent through Ably, and screens refetch

## Context

Screens must update within 3 seconds. Shared hosting and Vercel cannot keep long-lived connections open from the app. Sending data over the realtime channel would bypass permission checks.

## Decision

After a write, the server publishes a small signal (record type and id, never the data) on a topic per area. Listening screens refetch through the normal checked path. Ably holds the connections; browsers get listen-only tokens for their role's topics. A `redis-sse` adapter is the alternative on a VPS, and a `memory` adapter serves tests, all behind one realtime port.

## Options considered

| Option                                  | For                                                     | Against                                             |
| --------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| Signals through Ably (chosen)           | Works on every host; permissions apply to all data seen | An outside service                                  |
| Server-sent events with Postgres notify | No outside service                                      | Only on a VPS                                       |
| Polling every 3 s                       | Works anywhere                                          | Constant requests from every device, on mobile data |
| Pusher                                  | Equivalent                                              | Ably has connection-state events and token scoping  |

## Consequences

On reconnect a screen refetches once; live screens also refetch every 60 s as a safety net.

## Source

EPIC-01/D6; ARCH-006 §3
