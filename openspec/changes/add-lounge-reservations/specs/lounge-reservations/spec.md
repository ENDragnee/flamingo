# Spec Delta

## Purpose

Lets Flamingo take bookings for lounge sections and VIP tables, see who is expected, and seat guests smoothly when they arrive.

## ADDED Requirements

### Requirement: Create a reservation
Front desk, admin and waiters SHALL be able to create a reservation with guest name, phone, party size, date, start time, length, and either a section or a specific table.

#### Scenario: Book a VIP table
- **WHEN** front desk books table V1 for "Saba", 6 guests, Friday 21:00 for 3 hours
- **THEN** the reservation is saved as booked

### Requirement: Capacity check
The system SHALL warn when the party size is larger than the booked table's seat count.

#### Scenario: Too many guests
- **WHEN** staff book a 4-seat table for 6 guests
- **THEN** a warning shows and staff must confirm to save

### Requirement: Overlap check
The system MUST NOT allow two booked reservations on the same table with overlapping times.

#### Scenario: Overlapping booking
- **WHEN** V1 is booked Friday 21:00 to 00:00 and staff try to book V1 Friday 23:00
- **THEN** the second booking is refused and the clash is shown

### Requirement: Section reservations
A reservation for a section without a table SHALL be given a table in that section at seating.

#### Scenario: Seat a section booking
- **WHEN** a Lounge-section reservation arrives
- **THEN** staff must pick a free Lounge table to seat them

### Requirement: Seat a reservation
Seating a reservation SHALL open a bill on its table and set the reservation to seated.

#### Scenario: Guest arrives
- **WHEN** a waiter seats Saba's reservation at V1
- **THEN** V1 has an open bill and the reservation shows seated

### Requirement: Reservation end states
A reservation SHALL become completed when its bill closes, cancelled when staff cancel it, and no-show when staff mark it so after its start time.

#### Scenario: Guest does not come
- **WHEN** staff mark a reservation no-show 30 minutes after its start time
- **THEN** the reservation shows no-show and its table is free for that time

### Requirement: Upcoming reservations on the table board
The waiter's table board SHALL show a table's next reservation within the next 3 hours.

#### Scenario: Table booked tonight
- **WHEN** table L2 is booked for 20:00 and it is 18:30
- **THEN** L2 shows "Reserved 20:00" on the board
