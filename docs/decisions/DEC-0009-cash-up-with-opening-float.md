---
id: DEC-0009
title: The business day ends with a cash-up against an opening float, and any difference needs a note
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-04]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0009 · The business day ends with a cash-up against an opening float, and any difference needs a note

## Context

Cash handling needs an end-of-day check that the drawer matches what the system says was taken.

## Decision

Each business day starts with an opening float. At close the cashier counts the drawer; the system compares it with float plus cash taken, and any difference must be explained in a note.

## Options considered

| Option                               | For                                    | Against                       |
| ------------------------------------ | -------------------------------------- | ----------------------------- |
| Cash-up with float and note (chosen) | Differences are recorded and explained | One more step at close        |
| No cash-up                           | Faster close                           | Cash differences go unnoticed |

## Consequences

Day close records counted cash, expected cash and the note; reports show differences (EPIC-07).

## Source

Formerly OPEN-5; `openspec/changes/add-bill-payment/specs/day-close/spec.md`
