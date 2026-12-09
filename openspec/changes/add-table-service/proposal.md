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

- New tables for bills, rounds, round items, tickets, notifications and calls.
- Waiter (phone), bartender, cashier, kitchen and bar (tablet) screens.

## Decisions

- Tabs must be closed before the business day is closed (OPEN-4). Day close is specified in `add-bill-payment`.
