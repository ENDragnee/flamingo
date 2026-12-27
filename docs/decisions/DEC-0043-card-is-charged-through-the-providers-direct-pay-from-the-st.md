---
id: DEC-0043
title: Card is charged through the provider's direct pay from the staff phone, with the typed POS reference as fallback
status: accepted
date: 2026-12-27
decided-by: user ("they are using a phone app with a direct pay for post. they call it \"pos\"", 2026-12-27, and "Yes, do that" to the plan)
epics: [EPIC-04, EPIC-06]
answers: Q-02
supersedes: []
superseded-by: []
---

# DEC-0043 · Card is charged through the provider's direct pay from the staff phone, with the typed POS reference as fallback

## Context

DEC-0010 records cards by the POS terminal's approval reference and left open whether YagoutPay's POS is integrated (Q-02). YagoutPay's public API has no terminal or card-present endpoint: its "POS" is a phone app on the same direct pay the app already uses for mobile money. For card, direct pay with the `MASTERCARD` method answers with a card form (`data.formUrl`) instead of a phone prompt.

## Decision

The POS is integrated, through direct pay. When admin sets a provider for Card (DEC-0041's per-method setting), staff start a card charge from their phone like a mobile-money charge: the provider's card form opens on the staff phone, the guest enters the card there, and the charge counts as paid only after the server's own `verify` (DEC-0010). The payment keeps the provider's reference as its approval reference, so the "Card payments" requirement is met with the reference returned automatically. When Card has no provider, or the provider cannot be reached, staff record the card payment with the typed approval reference as today (`entry = pos`), and a typed entry while a provider is set for Card follows the manual fallback's review rules.

## Options considered

| Option                                           | For                                                                              | Against                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Direct pay card form on the staff phone (chosen) | Confirmed by the provider, the same flow as mobile money, no terminal API needed | The guest types the card on a staff phone; depends on YagoutPay enabling `MASTERCARD` |
| Typed approval reference only                    | No integration                                                                   | References can be invented; the user's "POS" is direct pay                            |
| Wait for a terminal API                          | Card-present                                                                     | YagoutPay documents none                                                              |

## Consequences

- FEATURE-0411 is rewritten as card through direct pay: Card joins the per-method provider setting, a charge's `redirect` answer becomes the card form instead of a failure, and the charge settles like any other (webhook, polling, `charges-sweep`).
- Card charges carry no phone number, so the charge and payment rules that assume a phone or a mobile-money method are widened for Card.
- The same flow serves folio card payments in EPIC-06.
- Chapa takes no card in this app (the port has no hosted channel); only YagoutPay can be set for Card.
