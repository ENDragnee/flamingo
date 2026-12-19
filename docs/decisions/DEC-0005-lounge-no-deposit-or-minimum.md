---
id: DEC-0005
title: Lounge reservations take no deposit and have no minimum spend
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-05]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0005 · Lounge reservations take no deposit and have no minimum spend

## Context

Lounge and VIP areas are reserved ahead. Deposits and minimum spends are common elsewhere, but each adds payment and refund rules.

## Decision

A lounge reservation holds a space for a time; it takes no deposit and sets no minimum spend.

## Options considered

| Option                         | For                                         | Against                              |
| ------------------------------ | ------------------------------------------- | ------------------------------------ |
| No deposit or minimum (chosen) | No payment flow at booking; no refund rules | No-shows cost nothing                |
| Deposit                        | Discourages no-shows                        | Needs payment at booking and refunds |

## Consequences

Reservations are records with a time window and an overlap check only. The default length is Q-04.

## Source

Formerly OPEN-1 in `openspec/roadmap.md`; `openspec/changes/add-lounge-reservations/specs/lounge-reservations/spec.md`
