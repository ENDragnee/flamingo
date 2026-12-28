# Proposal

## Why

The lounge and VIP tables are booked ahead, especially on weekends. Without reservations, staff double-book tables and cannot see who is expected tonight.

## What Changes

- Front desk, admin and waiters can book a section or a specific table for a date, time and party size.
- The system warns about overlapping bookings on the same table.
- Seating a reservation opens its bill on the table.
- Reservations end as completed, cancelled or no-show.
- No deposit and no minimum spend (DEC-0005 decided).

## Capabilities

### New Capabilities
- `lounge-reservations`: booking lounge sections and tables ahead, and seating guests when they arrive

### Modified Capabilities
- None

## Depends On

- `add-menu-and-venue` (sections and tables)
- `add-table-service` (seating opens a bill)
- EPIC-11, the module layering (DEC-0044): this epic is built after it, in its layout

## Impact

- New columns and rules on the existing `Reservation` table.
- Reservations screen for front desk and admin; today's reservations on the waiter's table board.

## Open Questions

- Answered: a reservation's default length is 2 hours (Q-04, EPIC-05/D4). The questions left are in `design.md`.
