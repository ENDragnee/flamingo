---
id: DEC-0035
title: Waiters on shift are the waiters who are signed in
status: accepted
date: 2026-12-26
decided-by: user (answer to Q-12, 2026-12-26)
epics: [EPIC-03]
answers: Q-12
supersedes: []
superseded-by: []
---

# DEC-0035 · Waiters on shift are the waiters who are signed in

## Context

The `customer-calls` spec sends a call from an unassigned table to "the waiters on shift". Flamingo has no shift roster: v4's Shift roster screen is an unplanned placeholder (DEC-0031).

## Decision

A waiter is on shift while they are signed in: their account is active and has a session that has not expired. A call from an unassigned table goes to every such waiter, through the `floor` topic and the shared calls list (EPIC-03/D7).

## Options considered

| Option             | For                                                     | Against                                                    |
| ------------------ | ------------------------------------------------------- | ---------------------------------------------------------- |
| Signed in (chosen) | Needs nothing new; sign-in is already the start of work | A waiter who forgets to sign out still counts              |
| A shift roster     | Exact; allows targeted alerts and shift reports         | A roster to keep, a screen to build, and no epic plans one |

## Consequences

- No per-person notification is written for a call from an unassigned table; attending it closes it for everyone.
- A roster can replace this later with a new DEC, without changing how calls are stored.
