---
id: DEC-0008
title: Every tab and bill closes before the business day closes
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-03, EPIC-04]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0008 · Every tab and bill closes before the business day closes

## Context

A business day groups sales for the cash-up and reports. Bills left open across days make the day's totals wrong.

## Decision

The business day cannot close while any tab or bill on it is still open.

## Options considered

| Option                          | For                         | Against                                             |
| ------------------------------- | --------------------------- | --------------------------------------------------- |
| Close everything first (chosen) | Each day's totals are final | Staff must settle or move late bills before closing |
| Carry open bills over           | No forced settling          | Sales land in the wrong day                         |

## Consequences

A bill needs an open business day (EPIC-03/D2); the day-close spec refuses while bills are open.

## Source

Formerly OPEN-4; `openspec/changes/add-bill-payment/specs/day-close/spec.md`
