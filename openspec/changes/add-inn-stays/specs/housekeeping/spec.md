# Spec Delta

## Purpose

Tracks whether each room is clean and usable, so guests are only checked into rooms that are ready.

## ADDED Requirements

### Requirement: Room status
Each room SHALL have one status: ready, occupied, dirty, cleaning or out of order.

#### Scenario: After check-out
- **WHEN** a guest checks out of room 104
- **THEN** room 104 is dirty

#### Scenario: After a move
- **WHEN** front desk moves the guest from room 104 to room 201
- **THEN** room 104 is dirty and room 201 is occupied

### Requirement: Cleaning flow
Housekeeping SHALL be able to move a dirty room to cleaning and a cleaning room to ready.

#### Scenario: Room cleaned
- **WHEN** housekeeping finishes room 104 and marks it ready
- **THEN** front desk can check a guest into room 104

#### Scenario: Skipping a step
- **WHEN** housekeeping marks a dirty room ready without starting to clean it
- **THEN** it is refused

#### Scenario: Not allowed
- **WHEN** a waiter tries to change a room's cleaning status
- **THEN** it is refused

#### Scenario: Ready for an arrival
- **WHEN** housekeeping marks room 104 ready and a guest is due to arrive in room 104 today
- **THEN** front desk is notified that room 104 is ready

### Requirement: Out of order
Housekeeping, front desk and admin SHALL be able to mark a room that is not occupied as out of order with a note, and return it to dirty when fixed.

#### Scenario: Broken shower
- **WHEN** housekeeping marks room 201 out of order with note "Shower leaking"
- **THEN** room 201 cannot be booked or checked into and the note shows on the room board

#### Scenario: Occupied room
- **WHEN** front desk tries to mark an occupied room out of order
- **THEN** it is refused

#### Scenario: Fixed
- **WHEN** housekeeping marks out-of-order room 201 fixed
- **THEN** room 201 is dirty, its note is cleared, and it can be booked again

### Requirement: Housekeeping board
Housekeeping SHALL see all rooms grouped by status, with rooms that have an arrival today marked first.

#### Scenario: Arrival in a dirty room
- **WHEN** room 104 is dirty and has a booking arriving today
- **THEN** room 104 is listed first and marked "Arrival today"

#### Scenario: Arrivals with no room yet
- **WHEN** two Deluxe Double bookings with no room assigned arrive today
- **THEN** the board says that two Deluxe Double arrivals are waiting for a room
