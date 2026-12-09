# Spec Delta

## Purpose

Lets the front desk sell rooms for dates, check guests in and out, and manage changes during a stay.

## ADDED Requirements

### Requirement: Create a booking
Front desk and admin SHALL be able to create a booking with guest name, phone, number of guests, check-in date, check-out date, and a room type or a specific room.

#### Scenario: Book by room type
- **WHEN** front desk books a Deluxe Double for 12 to 14 December
- **THEN** a booking for 2 nights is saved with no room yet assigned

### Requirement: Availability
The system MUST NOT accept a booking when no room of the requested type, or the requested room, is free for every night of the stay. Out-of-order rooms are not free.

#### Scenario: Fully booked type
- **WHEN** every Deluxe Double is booked on 13 December and front desk tries to book one for 12 to 14 December
- **THEN** the booking is refused and the clashing night is shown

### Requirement: Guest identity
At check-in front desk SHALL record the guest's ID or passport number. Guest ID and phone numbers MUST be visible only to front desk and admin.

#### Scenario: Waiter views a room charge
- **WHEN** a waiter charges a bill to room 104
- **THEN** the waiter does not see the guest's ID or phone number

### Requirement: Check in
Front desk SHALL check in a booking on or after its check-in date by assigning a ready room of the booked type. Check-in SHALL open the stay's folio and set the room to occupied.

#### Scenario: Room not ready
- **WHEN** front desk tries to check a guest into a room that is dirty
- **THEN** check-in is refused with "Room is not ready"

### Requirement: Check out
Front desk SHALL check a guest out only when the folio balance is zero. Check-out SHALL close the folio and set the room to dirty.

#### Scenario: Balance due
- **WHEN** front desk checks out a guest whose folio shows 1,200 ETB due
- **THEN** check-out is refused until the balance is paid

### Requirement: Extend a stay
Front desk SHALL be able to extend a stay when the room is free for the extra nights.

#### Scenario: Room booked after the stay
- **WHEN** a guest asks to stay one more night and the room is booked that night
- **THEN** the extension is refused and front desk is offered a room move

### Requirement: Move rooms
Front desk SHALL be able to move a checked-in guest to another ready room. The folio SHALL move with the guest and the old room SHALL become dirty.

#### Scenario: Guest moves
- **WHEN** front desk moves the guest from room 104 to ready room 201
- **THEN** room 201 is occupied, room 104 is dirty, and the folio is unchanged

### Requirement: Cancel and no-show
Front desk SHALL be able to cancel a booking before check-in, and mark it no-show after its check-in date has passed without check-in.

#### Scenario: Guest never arrives
- **WHEN** front desk marks yesterday's unchecked-in booking no-show
- **THEN** the booking shows no-show and its nights become free

### Requirement: Room board
Front desk SHALL see every room with its status, current guest, and today's arrivals and departures.

#### Scenario: Morning view
- **WHEN** front desk opens the room board
- **THEN** rooms due to check out today and bookings due to arrive today are marked
