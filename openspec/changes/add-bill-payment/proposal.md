# Proposal

## Why

Guests at a bar and lounge often split the bill, and managers need controlled discounts, comps and tip tracking. Telebirr, CBE Birr and card payments must be confirmed by a payment provider, not just typed in. v0 only recorded one method for the whole bill.

## What Changes

- Bills can be paid once every round is served (kept from v0), by Cash, Card, Telebirr or CBE Birr.
- Telebirr and CBE Birr are charged through a payment provider by a push request to the guest's phone; card payments go through a POS terminal. The provider (Chapa or YaGout) is not yet chosen, so the specs do not depend on it.
- If the provider is down, staff can record a payment by hand with a reference and a reason; it is flagged for review.
- Bills can be split by item or evenly; each part is paid separately.
- Discounts and comps need a reason; amounts above a limit set by admin need admin approval.
- Tips are recorded per payment and credited to the bill's owner.
- Admin can void an open bill with a reason.
- A business day is closed by the cashier: all bills and tabs must be closed, and the cashier counts the cash drawer against recorded cash (OPEN-4 and OPEN-5 decided).
- Charge to room is added later by `add-inn-stays`.

## Capabilities

### New Capabilities
- `bill-payment`: closing bills, splitting, discounts, comps, tips and voids
- `day-close`: closing the business day and the cash drawer count
- `payment-gateway`: charging Telebirr, CBE Birr and cards through a payment provider, and the manual fallback

### Modified Capabilities
- None

## Depends On

- `add-table-service`

## Impact

- New tables for bill parts, payments, adjustments (discounts and comps) and tips.
- Payment panel on the waiter and cashier screens; void action for admin.
- Integration with a payment provider (Chapa or YaGout direct charge) and a POS card terminal (YaGout). Provider callbacks must reach the server.

## Open Questions

- OPEN-6a: Chapa or YaGout for mobile-money direct charge? Decide before design.md.
- OPEN-6b: is the YaGout POS terminal integrated (amount sent to it, result returned) or standalone (staff enter its approval code)? Specs cover both by requiring the approval reference.
- OPEN-6c: refunds through the provider are not in v1. Should they be?
