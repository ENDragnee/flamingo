---
id: DEC-0010
title: Mobile money is charged through a provider's push charge, cards by POS approval reference, and manual entries are flagged for review
status: accepted
date: 2026-12-08
decided-by: user (answers to the roadmap's open questions)
epics: [EPIC-04, EPIC-06]
answers: —
supersedes: []
superseded-by: []
---

# DEC-0010 · Mobile money is charged through a provider's push charge, cards by POS approval reference, and manual entries are flagged for review

## Context

Guests pay with cash, card, Telebirr, CBE Birr or charge to room. Typing a mobile-money reference by hand is easy to fake; a provider can push a charge to the guest's phone and confirm it.

## Decision

Telebirr and CBE Birr are charged through a payment provider's push charge to the guest's phone, confirmed by webhook. Cards go through a POS terminal, and the cashier records its approval reference. When the provider is down, a manual entry is allowed but flagged for review. Every payment stores the provider's reference.

## Options considered

| Option                        | For                                                | Against                                |
| ----------------------------- | -------------------------------------------------- | -------------------------------------- |
| Provider push charge (chosen) | Payment is confirmed by the provider, not typed in | Depends on a provider and its webhooks |
| Manual reference only         | No integration                                     | References can be invented             |

## Consequences

Specs stay provider-neutral behind a payments port. Which provider (Q-01), how the POS connects (Q-02) and refunds (Q-03) are still open. The same rules apply to floor bills and room folios.

## Source

Formerly OPEN-6; `openspec/changes/add-bill-payment/specs/payment-gateway/spec.md`
