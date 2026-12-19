---
id: DEC-0003
title: A cashier approves every round before a station sees it
status: accepted
date: 2026-12-08
decided-by: user (scope review of the v0 prototype)
epics: [EPIC-03]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0003 · A cashier approves every round before a station sees it

## Context

v0 had a cashier gate: a waiter's batch of items waited for cashier validation before the kitchen saw it. The question was whether to keep it, at the cost of speed.

## Decision

Keep the gate. Every round a waiter sends waits for a cashier's approval, and only approval creates station tickets.

## Options considered

| Option                         | For                                                                          | Against                                               |
| ------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| Keep the cashier gate (chosen) | Cash control: nothing is prepared that is not on a bill the cashier has seen | A step between order and preparation                  |
| Send straight to stations      | Faster service                                                               | Items can be prepared and served without being billed |

## Consequences

The cashier screen is a live queue, and approval is the point where tickets, numbers and audit entries are written (EPIC-03/D5).

## Source

`openspec/changes/add-table-service/specs/cashier-approval/spec.md`
