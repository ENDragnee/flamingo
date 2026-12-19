# Proposal

## Why

Flamingo is also an inn. Rooms, bookings, guest bills and cleaning are tracked outside the system today, and guests cannot put bar or lounge spending on their room. v0 had no lodging features.

## What Changes

- Admin manages room types, one nightly rate per room type (DEC-0007 decided), and rooms.
- Front desk books rooms, checks guests in and out, extends stays and moves guests.
- Each stay has a folio (the room's running bill): nightly charges, items charged to the room, and payments.
- Bar, lounge and food bills can be charged to a checked-in guest's room.
- Check-out needs a zero folio balance.
- Housekeeping tracks each room's cleaning status; front desk can only check guests into ready rooms.

## Capabilities

### New Capabilities
- `room-inventory`: room types, nightly rates and rooms
- `room-bookings`: bookings, availability, check-in, check-out, extensions and room moves
- `guest-folio`: the stay's running bill, charge to room, and folio payments
- `housekeeping`: room cleaning and out-of-order status

### Modified Capabilities
- None (charge to room is specified in `guest-folio`; it adds a payment option to the `bill-payment` panel without changing its requirements)

## Depends On

- `add-staff-access` (front desk and housekeeping roles)
- `add-bill-payment` (charge to room is a way to close a bill)

## Impact

- New tables for room types, rooms, guests, bookings, folios and folio lines.
- Front desk screens (room board, bookings, folios) and housekeeping screen.
- Daily job to post nightly room charges.
- Guest ID and phone numbers are personal data: visible only to front desk and admin.

## Open Questions

- Check-in and check-out times (proposed: check-in from 14:00, check-out by 11:00).
