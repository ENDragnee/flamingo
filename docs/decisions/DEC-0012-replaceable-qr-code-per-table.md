---
id: DEC-0012
title: Each table has a QR code, and its code can be replaced
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-02, EPIC-08]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0012 · Each table has a QR code, and its code can be replaced

## Context

Guests scan a code at the table to see the menu or call a waiter. A code printed once could be copied and used from elsewhere.

## Decision

Every table has its own QR code value, and an admin can replace it, which makes the old printed code stop working.

## Options considered

| Option                                  | For                            | Against                      |
| --------------------------------------- | ------------------------------ | ---------------------------- |
| One replaceable code per table (chosen) | A leaked code can be withdrawn | Reprinting after a change    |
| One code for the venue                  | One print                      | Calls cannot say which table |

## Consequences

Tables carry a QR value from the start (EPIC-02/D7); public calls look a table up by it.

## Source

Formerly OPEN-8; `openspec/changes/add-public-site/specs/public-site/spec.md`
