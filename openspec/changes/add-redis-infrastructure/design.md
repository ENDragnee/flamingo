# Design

The decisions are DECs, because each reaches past one epic: DEC-0037 (the switch), DEC-0038 (idempotency) and DEC-0039 (the outbox and a person's own topic). The keys, the publishing order and the `outbox` job are ARCH-006 §3, §4 and §6. This file holds only what is particular to building it.

### D1. Two lanes on one base

- FEATURE-1001 is the base: the switch, the shared client, the limits and the access cache with its `Ctx.cache` port. Lane A (FEATURE-1002, 1003) and lane B (FEATURE-1004 to 1006) stacked on it and were merged together in FEATURE-1007.
- Lane B moved signals inside the transaction, so lane A's menu clear, written to run after `withTx` returned, would have run before the commit. The integration registers it as an after-commit hook through `currentTx()`, and `withTx` awaits those hooks before it returns (ARCH-006 §4).
