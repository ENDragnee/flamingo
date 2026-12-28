---
id: DEC-0042
title: No refunds through the payment provider in v1
status: accepted
date: 2026-12-26
decided-by: user (answer to Q-03, 2026-12-26)
epics: [EPIC-04, EPIC-06]
answers: Q-03
supersedes: []
superseded-by: []
---

# DEC-0042 · No refunds through the payment provider in v1

## Context

A `Payment` is never edited (ARCH-009 §3.4), so a refund would be a record of its own linked to the payment and its charge. YagoutPay has no refund endpoint, and Chapa's refund needs its own states, retries and reconciliation. A guest overcharged at a bar is rare, and a late provider confirmation is already flagged as an overpayment for the cashier (EPIC-04 payment-gateway spec, "Late confirmation").

## Decision

v1 makes no refunds through a payment provider. The payment port has no refund operation, and the schema gets no `Refund` model. Money owed back to a guest, an overpayment included, is returned outside the system (cash from the drawer, or at the provider's own dashboard), and the payment stays recorded and flagged for admin review.

## Options considered

| Option                             | For                                                 | Against                                                            |
| ---------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| No provider refunds in v1 (chosen) | Less to build and reconcile; YagoutPay cannot do it | A refund is made by hand and does not show in the system's totals  |
| Refunds through the provider in v1 | Money goes back to the same wallet, recorded        | Works with one provider only; refund states and failures to handle |

## Consequences

- `@waldo/payments` drops maya-flix's refund and dispute ports when it is ported (EPIC-04/D11).
- The audit action `payment.refunded` stays unused until a later change adds refunds; that change is a new DEC.
- Reports count an overpayment out of revenue (ARCH-009 §6) whether or not it was given back.
