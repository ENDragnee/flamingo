# Spec Delta

## Purpose

Defines the inn's rooms, what type each room is, and what a night costs.

## ADDED Requirements

### Requirement: Room types
Admin SHALL be able to add and edit room types with a name, maximum guests and a nightly rate in ETB.

#### Scenario: Add a room type
- **WHEN** admin adds "Deluxe Double", 2 guests, 3,500 ETB per night
- **THEN** the type is available when adding rooms and booking

#### Scenario: Duplicate type name
- **WHEN** admin adds "deluxe double" and "Deluxe Double" already exists
- **THEN** the type is not created and the name is named as the problem

#### Scenario: Rate not positive
- **WHEN** admin saves a room type with a nightly rate of 0 ETB
- **THEN** it is refused and the rate is named as the problem

#### Scenario: Not allowed
- **WHEN** front desk tries to add a room type or change a rate
- **THEN** it is refused

### Requirement: Rooms
Admin SHALL be able to add rooms with a unique room number and a room type, and change a room's type.

#### Scenario: Add a room
- **WHEN** admin adds room 106, a Standard on floor 1
- **THEN** room 106 is on the room board as ready and can be booked

#### Scenario: Duplicate room number
- **WHEN** admin adds room 104 and room 104 already exists
- **THEN** the room is not created

#### Scenario: Change the type of a booked room
- **WHEN** admin changes room 104 from Twin to Deluxe while it is booked for next week
- **THEN** the type stays Twin and admin is told about the booking

### Requirement: Rate changes
A new nightly rate SHALL apply to nights posted after the change. Nights already posted to a folio SHALL keep their rate.

#### Scenario: Rate rises mid-stay
- **WHEN** a guest's first night was posted at 3,500 ETB and admin raises the rate to 3,800 ETB
- **THEN** the first night stays 3,500 ETB and later nights post at 3,800 ETB

### Requirement: Room removal
Admin SHALL be able to remove a room only if it has no current or future booking.

#### Scenario: Room with a future booking
- **WHEN** admin tries to remove a room booked for next week
- **THEN** the room stays and admin is told about the booking

#### Scenario: Remove a free room
- **WHEN** admin removes room 106, which has no current or future booking
- **THEN** room 106 is no longer listed or bookable, its past stays keep it, and a new room can take the number 106
