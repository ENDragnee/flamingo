---
id: DEC-0018
title: Append-only ledgers are enforced by the database
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-01, EPIC-06, EPIC-09]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0018 · Append-only ledgers are enforced by the database

## Context

The audit log, folio lines, stock movements and room status history must never be edited, even by mistake or through an admin connection.

## Decision

The app's database user may only insert into these tables, and a trigger raises an error on any UPDATE or DELETE. It guards `AuditEntry`, `FolioLine`, `StockMovement` and `RoomStatusLog`. Audit entries are written in the same transaction as the action.

## Options considered

| Option                             | For                      | Against                                    |
| ---------------------------------- | ------------------------ | ------------------------------------------ |
| Database role and trigger (chosen) | Holds whatever code runs | SQL kept by hand in migrations             |
| Application convention             | No SQL                   | One bug or admin query can rewrite history |

## Consequences

Corrections are new rows that reverse earlier ones, never edits.

## Source

EPIC-01/D5; ARCH-009 §5; the `init` migration in `packages/db/prisma/migrations/`
