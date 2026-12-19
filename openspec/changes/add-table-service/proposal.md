# Proposal

## Why

This is the core of service: getting an order from the guest to the bar or kitchen and back to the guest. v0 proved the flow with one kitchen. Flamingo needs separate bar and kitchen queues, bills that are not tied to a table (tabs at the bar counter), and a bartender role.

## What Changes

- Waiters and bartenders open bills on a table or as a named tab.
- Items are added in rounds; each round goes to the cashier for approval (kept from v0).
- On approval, a round splits into a bar ticket and/or a kitchen ticket.
- Bar and kitchen each have their own queue; marking a ticket ready notifies the waiter.
- Waiters mark tickets served.
- Guests' calls for a waiter reach the right waiter.

## Capabilities

### New Capabilities
- `table-service`: bills on tables and tabs, rounds, serving, and waiter notifications
- `cashier-approval`: the cashier's check of every round before it reaches a station
- `station-tickets`: bar and kitchen queues, ticket preparation and readiness
- `customer-calls`: guest requests for a waiter and how they are routed

### Modified Capabilities
- None

## Depends On

- `add-staff-access`
- `add-menu-and-venue`

## Impact

- Uses the tables already in the schema (`Bill`, `Round`, `RoundItem`, `Ticket`, `TicketCounter`, `TableCall`, `Notification`, `BusinessDay`) and adds two database rules: one draft round per bill, and no ticket without an approved round.
- Waiter (phone), bartender, cashier, kitchen and bar (tablet) screens.

## Decisions

- Tabs must be closed before the business day is closed (DEC-0008). Day close is specified in `add-bill-payment`.
- Every bill belongs to a business day, so this epic builds the cashier's "Open the day" step (the "Opening float" requirement of `add-bill-payment`'s day-close spec) ahead of the rest of day close.
- The guest's "Call waiter" request arrives through the table's QR code. This epic builds the call and its routing; the public table page that shows the button is built in `add-public-site`.

## Open Questions

- Do ticket numbers start again at B-1 and K-1 each business day, or count up forever? The specs only say they count up.
- The v2 prototype's station board also has "on hold", "chase" (the waiter asks for a ticket now), "remake" and "cancel". The schema supports them, but the specs do not. Add them to `station-tickets` before build, or leave them for a later change?
