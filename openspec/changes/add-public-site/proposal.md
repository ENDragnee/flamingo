# Proposal

## Why

Guests need to see what Flamingo offers before they come and the menu when they are seated, and seated guests need a simple way to call a waiter. The repo still shows the Next.js starter page.

## What Changes

- A public Flamingo home page: bar, lounge, rooms, location, opening hours and contact.
- A public menu that always matches the live menu, with sold-out items marked.
- A QR code on each table opens the menu with a "Call waiter" button for that table (calls are handled by `customer-calls` in `add-table-service`).
- Guests can send a room booking request or a lounge reservation request. Front desk confirms by phone and creates the real booking or reservation (DEC-0006 decided: request form).

## Capabilities

### New Capabilities
- `public-site`: pages guests can see without signing in, including table QR pages
- `booking-requests`: guest requests for rooms and lounge tables, and how front desk handles them

### Modified Capabilities
- None

## Depends On

- `add-menu-and-venue` (live menu, tables)
- `add-table-service` (customer calls)
- `add-lounge-reservations` and `add-inn-stays` (confirmed requests become reservations and bookings)

## Impact

- Public routes in the Next.js app; replaces the starter page.
- Content (photos, copy, hours, address) must come from Flamingo.

## Decisions

- DEC-0006: online booking is a request form; nothing is booked until front desk confirms.
- DEC-0012: each table has its own QR code.

## Open Questions

- Should guests be told by SMS when their request is confirmed or declined (Q-06)? The design assumes front desk phones them; its Open Questions list the rest.
