---
id: DEC-0006
title: Online booking is a request that the front desk confirms by phone
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-08]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0006 · Online booking is a request that the front desk confirms by phone

## Context

Guests can ask for a room or a lounge space on the public site. A live booking engine would need availability, payment and cancellation online.

## Decision

The public site collects a booking request. Front desk staff see it, call the guest and confirm or decline it; nothing is reserved until they do.

## Options considered

| Option                 | For                                                | Against                                                  |
| ---------------------- | -------------------------------------------------- | -------------------------------------------------------- |
| Request form (chosen)  | No online payment; staff keep control of the rooms | Not instant for the guest                                |
| Instant online booking | Instant                                            | Needs live availability, payments and cancellation rules |

## Consequences

Booking requests are their own records, turned into reservations or bookings by staff. Deposits on requests (seen in the v2 prototype) would conflict with this: Q-11.

## Source

Formerly OPEN-2; `openspec/changes/add-public-site/specs/booking-requests/spec.md`
