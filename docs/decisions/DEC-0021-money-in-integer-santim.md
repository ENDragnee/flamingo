---
id: DEC-0021
title: Money is stored as integer santim
status: accepted
date: 2026-12-15
decided-by: proposed by Claude, accepted by the user (PR #1)
epics: [EPIC-02, EPIC-03, EPIC-04, EPIC-06, EPIC-07]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0021 · Money is stored as integer santim

## Context

Bills, splits, discounts, tips and reports must add up exactly. Floating point does not.

## Decision

Every amount is an integer number of santim (1 ETB = 100 santim). Percentages are basis points. Totals are summed in SQL as `bigint`. Formatting and splitting live in `@waldo/shared` (`etb()`, `splitEven()`).

## Options considered

| Option                  | For                  | Against                               |
| ----------------------- | -------------------- | ------------------------------------- |
| Integer santim (chosen) | Exact; simple to sum | Convert at the edges                  |
| Decimal columns         | Readable in SQL      | Easy to mix with floats in TypeScript |

## Consequences

One row holds up to 21,474,836.47 ETB. A split gives leftover santim to the first shares.

## Source

ARCH-009 §1; `packages/shared/src/money.ts`
