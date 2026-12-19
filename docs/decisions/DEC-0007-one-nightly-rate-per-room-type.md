---
id: DEC-0007
title: Each room type has one nightly rate
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-06]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0007 · Each room type has one nightly rate

## Context

Rates could vary by season, weekday or guest, or stay flat per room type.

## Decision

Each room type has one nightly rate. Each night of a stay is charged at that rate, plus any other charges on the folio.

## Options considered

| Option                          | For                            | Against                                    |
| ------------------------------- | ------------------------------ | ------------------------------------------ |
| One rate per room type (chosen) | Simple to price and to explain | No seasonal pricing                        |
| Rate plans                      | Flexible                       | A pricing engine the venue did not ask for |

## Consequences

Each night is posted to the folio at the rate of the day it is posted; a rate change applies to later nights only, and posted nights keep their amount.

## Source

Formerly OPEN-3; `openspec/changes/add-inn-stays/specs/room-bookings/spec.md`
