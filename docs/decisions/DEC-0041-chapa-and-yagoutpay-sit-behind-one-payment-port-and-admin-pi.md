---
id: DEC-0041
title: Chapa and YagoutPay sit behind one payment port, and admin picks the provider for each method
status: accepted
date: 2026-12-26
decided-by: user (answer to Q-01, 2026-12-26)
epics: [EPIC-04, EPIC-06]
answers: Q-01
supersedes: []
superseded-by: []
---

# DEC-0041 · Chapa and YagoutPay sit behind one payment port, and admin picks the provider for each method

## Context

DEC-0010 has Telebirr and CBE Birr charged by a provider's push charge behind a payments port, and left the provider open (Q-01). Chapa and YagoutPay can both push a charge to an Ethiopian wallet, and each has methods, fees and outages of its own. A provider can be down while the other works, and the venue may hold an account with one before the other.

## Decision

Both providers sit behind one payment port (`@waldo/payments`, ARCH-006 §5). Admin picks the provider for each method in settings, for example Telebirr through Chapa and CBE Birr through YagoutPay. A charge keeps the provider it started with until it ends, whatever the setting says later. There is no automatic failover: when the chosen provider is down, staff record the payment by hand (DEC-0010's manual fallback).

A provider is usable only when its switch is on: `CHAPA_ENABLED=true` or `YAGOUTPAY_ENABLED=true`, each defaulting to `false`, which then requires that provider's keys (the pattern of DEC-0037). The `simulated` provider, which needs no keys, is the default for development, demos and the end-to-end tests. Keys come only from the environment, never from the repository or the database.

## Options considered

| Option                                    | For                                                                       | Against                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Both behind one port, per method (chosen) | Each method uses the provider that serves it best; no code change to move | Two adapters to build and keep passing the same contract tests        |
| One provider for everything               | One integration                                                           | A provider's outage or missing method stops that method for everyone  |
| Automatic failover to the other provider  | Fewer manual payments                                                     | A charge could reach the guest twice; harder to reconcile and support |

## Consequences

- `@waldo/payments` holds the provider-neutral port, the settlement rules and their contract tests; `@waldo/chapa` and `@waldo/yagoutpay` each pass those tests (EPIC-04/D11).
- `GatewayCharge.provider` records the provider of each charge, and webhooks arrive per provider at `/api/webhooks/payments/{provider}`.
- A method whose provider is not switched on, or not set, offers only the manual fallback.
- Folio payments at the front desk (EPIC-06) use the same setting and the same port.
- Card payments stay a typed POS approval reference (DEC-0010); Q-02 is still open.
