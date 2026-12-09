# Spec Delta

## Purpose

Tracks whether each room is clean and usable, so guests are only checked into rooms that are ready.

## ADDED Requirements

### Requirement: Room status
Each room SHALL have one status: ready, occupied, dirty, cleaning or out of order.

#### Scenario: After check-out
- **WHEN** a guest checks out of room 104
- **THEN** room 104 is dirty

### Requirement: Cleaning flow
Housekeeping SHALL be able to move a dirty room to cleaning and a cleaning room to ready.

#### Scenario: Room cleaned
- **WHEN** housekeeping finishes room 104 and marks it ready
- **THEN** front desk can check a guest into room 104

### Requirement: Out of order
Housekeeping, front desk and admin SHALL be able to mark a room that is not occupied as out of order with a note, and return it to dirty when fixed.

#### Scenario: Broken shower
- **WHEN** housekeeping marks room 201 out of order with note "Shower leaking"
- **THEN** room 201 cannot be booked or checked into and the note shows on the room board

### Requirement: Housekeeping board
Housekeeping SHALL see all rooms grouped by status, with rooms that have an arrival today marked first.

#### Scenario: Arrival in a dirty room
- **WHEN** room 104 is dirty and has a booking arriving today
- **THEN** room 104 is listed first and marked "Arrival today"
