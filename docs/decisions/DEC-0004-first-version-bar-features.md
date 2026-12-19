---
id: DEC-0004
title: The first version has tabs, lounge reservations, split bills, discounts, comps and tips, but not happy-hour pricing
status: accepted
date: 2026-12-08
decided-by: user (scope review of the v0 prototype)
epics: [EPIC-03, EPIC-04, EPIC-05]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0004 · The first version has tabs, lounge reservations, split bills, discounts, comps and tips, but not happy-hour pricing

## Context

The bar and lounge need features a restaurant demo did not: guests who drink without a table, VIP areas, and groups that pay separately.

## Decision

Version 1 includes open tabs that are not tied to a table, lounge and VIP reservations, split bills, discounts, comps and tips. Happy-hour pricing is not in version 1.

## Options considered

| Option            | For                              | Against                                                                |
| ----------------- | -------------------------------- | ---------------------------------------------------------------------- |
| This set (chosen) | Covers how the bar actually runs | More billing rules in EPIC-04                                          |
| Also happy hour   | Common in bars                   | Time-based prices complicate the price snapshot; not needed at opening |

## Consequences

Prices do not vary by time of day in v1; a round copies the serve's one price (EPIC-02/D2, EPIC-03/D4).

## Source

`openspec/changes/add-bill-payment/`, `openspec/changes/add-lounge-reservations/`
