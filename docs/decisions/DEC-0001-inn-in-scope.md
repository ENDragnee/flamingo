---
id: DEC-0001
title: The inn is in scope: room bookings, check-in and check-out, charge to room and housekeeping
status: accepted
date: 2026-12-08
decided-by: user (scope review of the v0 prototype)
epics: [EPIC-06]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0001 · The inn is in scope: room bookings, check-in and check-out, charge to room and housekeeping

## Context

The v0 prototype (`idea-board/v0/`) is a restaurant ordering demo. Flamingo also lets guest rooms, so the question was whether lodging belongs in the same system or stays on paper.

## Decision

Lodging is part of Flamingo: room inventory, bookings, check-in and check-out, a guest folio that collects room charges and is settled at check-out, and housekeeping room status.

## Options considered

| Option                      | For                                                          | Against                                      |
| --------------------------- | ------------------------------------------------------------ | -------------------------------------------- |
| In the same system (chosen) | One bill can be charged to a room; one set of staff accounts | Adds epic 6, the largest epic                |
| Separate lodging software   | Less to build                                                | Charge to room becomes manual reconciliation |

## Consequences

Charge to room is a payment method (EPIC-04 and EPIC-06). Front desk and housekeeping are staff roles.

## Source

`openspec/changes/add-inn-stays/`
