# Spec Delta

## Purpose

Defines the inn's rooms, what type each room is, and what a night costs.

## ADDED Requirements

### Requirement: Room types
Admin SHALL be able to add and edit room types with a name, maximum guests and a nightly rate in ETB.

#### Scenario: Add a room type
- **WHEN** admin adds "Deluxe Double", 2 guests, 3,500 ETB per night
- **THEN** the type is available when adding rooms and booking

### Requirement: Rooms
Admin SHALL be able to add rooms with a unique room number and a room type, and change a room's type.

#### Scenario: Duplicate room number
- **WHEN** admin adds room 104 and room 104 already exists
- **THEN** the room is not created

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
