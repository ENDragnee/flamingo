---
id: DEC-0024
title: Use cases call Prisma directly, and ports exist only where there are two adapters
status: superseded
date: 2026-12-15
decided-by: proposed by Claude when the user asked whether ports and adapters with controller, service and repository layers were overkill
epics: [EPIC-01]
answers: —
supersedes: []
superseded-by: [DEC-0044]
---

# DEC-0024 · Use cases call Prisma directly, and ports exist only where there are two adapters

## Context

Hono can host a ports-and-adapters design. A full set of layers per entity (controller, service, repository interface and implementation) multiplies files without adding a second implementation of anything.

## Decision

Four layers: presentation (Hono routes), application (one use case per file, `(ctx, input) → Result`, which is the service), domain (pure rules) and infrastructure (Prisma, used directly). There is no repository interface over Prisma. Ports exist only where two or more implementations are real: payments, realtime, Redis and the clock.

## Options considered

| Option                             | For                                                             | Against                                               |
| ---------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------- |
| Ports only where needed (proposed) | Fewer files; each port has a real second adapter or test double | Swapping the database would touch infrastructure code |
| Full layers per entity             | Uniform                                                         | Mostly pass-through code                              |
| No layers                          | Least code                                                      | Rules leak into routes and pages                      |

## Consequences

The layer rules are in ARCH-002 §2 and ARCH-003. Confirm or change this decision; until then it is `proposed`.

## Source

ARCH-003
