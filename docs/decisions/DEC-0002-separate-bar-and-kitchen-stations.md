---
id: DEC-0002
title: Bar and kitchen are separate stations, and one round splits into a ticket per station
status: accepted
date: 2026-12-08
decided-by: user (scope review of the v0 prototype)
epics: [EPIC-02, EPIC-03]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0002 · Bar and kitchen are separate stations, and one round splits into a ticket per station

## Context

In v0 every order went to one kitchen. Flamingo has a bar and a kitchen that prepare different items in different places.

## Decision

Each menu item belongs to a station (bar or kitchen). When a round is approved it becomes one ticket per station that has items in it, and each station sees only its own tickets.

## Options considered

| Option                          | For                                                                  | Against                                                  |
| ------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------- |
| One ticket per station (chosen) | Each station sees only its work; bar and kitchen progress separately | A round's state depends on several tickets               |
| One shared queue                | Simpler                                                              | Bartenders scroll past food, and the kitchen past drinks |

## Consequences

Items carry a station; ticket numbers are per station (`B-1`, `K-1`). See EPIC-03/D5.

## Source

`openspec/changes/add-table-service/specs/station-tickets/spec.md`
