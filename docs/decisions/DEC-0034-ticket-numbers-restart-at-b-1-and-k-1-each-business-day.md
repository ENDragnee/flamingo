---
id: DEC-0034
title: Ticket numbers restart at B-1 and K-1 each business day
status: accepted
date: 2026-12-26
decided-by: user (answer to Q-08, 2026-12-26)
epics: [EPIC-03]
answers: Q-08
supersedes: []
superseded-by: []
---

# DEC-0034 · Ticket numbers restart at B-1 and K-1 each business day

## Context

The `station-tickets` spec said only that bar and kitchen ticket numbers count up. Counting up forever gives numbers like K-10412 within a few months, which are hard to call across a kitchen. The schema counted per station alone (`TicketCounter` keyed by `station`, `Ticket` unique on `(station, number)`).

## Decision

Each business day numbers its tickets from B-1 and K-1, counting up per station with no gaps. A number is unique within its day and station, not for ever.

## Options considered

| Option                             | For                                                            | Against                                                     |
| ---------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------- |
| Restart each business day (chosen) | Short numbers that staff can call out; matches the day's close | A number alone does not name a ticket across days           |
| Count up forever                   | One number names a ticket for ever                             | Numbers grow long; staff read them aloud many times a night |

## Consequences

- `Ticket` carries its bill's `businessDayId` and is unique on `(businessDayId, station, number)`. `TicketCounter` is keyed by `(businessDayId, station)`; approval takes the next number with an upsert on that key, so a new day needs no counter rows first (EPIC-03/D5, ARCH-009 §3.3).
- The `ticket_needs_approved_round` trigger also refuses a ticket whose day is not its bill's day.
- Reports and screens that list tickets across days show the day beside the number.
