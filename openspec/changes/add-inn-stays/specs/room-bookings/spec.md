# Spec Delta

## Purpose

Lets the front desk sell rooms for dates, check guests in and out, and manage changes during a stay.

## ADDED Requirements

### Requirement: Create a booking
Front desk and admin SHALL be able to create a booking with guest name, phone, number of guests, check-in date, check-out date, and a room type or a specific room.

#### Scenario: Book by room type
- **WHEN** front desk books a Deluxe Double for 12 to 14 December
- **THEN** a booking for 2 nights is saved with no room yet assigned

#### Scenario: Book a specific room
- **WHEN** front desk books room 201 for 12 to 14 December
- **THEN** a booking for 2 nights is saved with room 201 and room 201's type

#### Scenario: Too many guests
- **WHEN** front desk books a Deluxe Double, which takes 2 guests, for 3 guests
- **THEN** the booking is refused and the number of guests is named as the problem

#### Scenario: Dates the wrong way round
- **WHEN** front desk books a check-out date that is not after the check-in date, or a check-in date already past
- **THEN** the booking is refused and the date is named as the problem

#### Scenario: Not allowed
- **WHEN** a waiter or housekeeping tries to create a booking
- **THEN** it is refused

### Requirement: Change a booking
Front desk and admin SHALL be able to change a booking's guest details, dates, room type and room before check-in, with availability checked again. After check-in, only the guest's details can be changed this way; dates and rooms change through an extension or a move.

#### Scenario: Move to dates that are full
- **WHEN** front desk moves a Deluxe Double booking to nights on which every Deluxe Double is booked
- **THEN** the change is refused, the clashing night is shown, and the booking keeps its dates

#### Scenario: Changed by someone else
- **WHEN** two front desk staff change the same booking at once
- **THEN** one change is saved and the other is told the booking changed

### Requirement: Availability
The system MUST NOT accept a booking when no room of the requested type, or the requested room, is free for every night of the stay. Out-of-order rooms are not free.

#### Scenario: Fully booked type
- **WHEN** every Deluxe Double is booked on 13 December and front desk tries to book one for 12 to 14 December
- **THEN** the booking is refused and the clashing night is shown

#### Scenario: Room already booked
- **WHEN** room 201 is booked for 13 to 15 December and front desk books room 201 for 12 to 14 December
- **THEN** the booking is refused and the clashing booking's dates are shown

#### Scenario: Back to back
- **WHEN** room 201 is booked for 12 to 14 December and front desk books it for 14 to 16 December
- **THEN** the booking is saved, because the first guest leaves on the morning the second arrives

#### Scenario: Room out of order
- **WHEN** front desk books room 205, which is out of order
- **THEN** the booking is refused with the room's out-of-order note

#### Scenario: Two staff at once
- **WHEN** one Deluxe Double is left for 13 December and two front desk staff book it at the same moment
- **THEN** one booking is saved and the other is refused with the clashing night

### Requirement: Guest identity
At check-in front desk SHALL record the guest's ID or passport number. Guest ID and phone numbers MUST be visible only to front desk and admin.

#### Scenario: Waiter views a room charge
- **WHEN** a waiter charges a bill to room 104
- **THEN** the waiter does not see the guest's ID or phone number

#### Scenario: Check in without an ID
- **WHEN** front desk checks a guest in without an ID or passport number
- **THEN** check-in is refused and the ID is named as the problem

#### Scenario: Housekeeping views the rooms
- **WHEN** housekeeping opens the housekeeping board
- **THEN** it shows which rooms have an arrival, without the guest's name, phone or ID

### Requirement: Check-in and check-out times
The inn SHALL have a check-in time and a check-out time, 14:00 and 11:00 unless admin changes them, in the venue's timezone. A guest still checked in at the check-out time on a date of their stay stays that night.

#### Scenario: Default times
- **WHEN** admin has not changed the times
- **THEN** the booking form and the room board show check-in from 14:00 and check-out by 11:00

#### Scenario: Admin changes the times
- **WHEN** admin sets check-out to 12:00
- **THEN** the next night is charged from 12:00, and the change is recorded

### Requirement: Check in
Front desk SHALL check in a booking on or after its check-in date by assigning a ready room of the booked type. Check-in SHALL open the stay's folio and set the room to occupied.

#### Scenario: Check in by room type
- **WHEN** front desk checks in a Deluxe Double booking on its check-in date and assigns ready room 201
- **THEN** the booking is checked in, room 201 is occupied, and its folio is open with the first night on it

#### Scenario: Room not ready
- **WHEN** front desk tries to check a guest into a room that is dirty
- **THEN** check-in is refused with "Room is not ready"

#### Scenario: Before the arrival date
- **WHEN** front desk tries to check in a booking for tomorrow
- **THEN** check-in is refused

#### Scenario: Late arrival
- **WHEN** a guest booked for 12 to 14 December arrives on 13 December at 16:00
- **THEN** the stay starts on 13 December, and the night of 12 December is not charged

### Requirement: Check out
Front desk SHALL check a guest out only when the folio balance is zero. Check-out SHALL close the folio and set the room to dirty.

#### Scenario: Balance due
- **WHEN** front desk checks out a guest whose folio shows 1,200 ETB due
- **THEN** check-out is refused until the balance is paid

#### Scenario: Settled folio
- **WHEN** front desk checks out a guest whose folio balance is zero
- **THEN** the booking is checked out, the folio is closed, and the room is dirty

#### Scenario: Early departure
- **WHEN** a guest booked for 12 to 15 December checks out on 13 December at 10:00 with a zero balance
- **THEN** the stay ends on 13 December, and the nights of 13 and 14 December are free again

#### Scenario: Charge still waiting
- **WHEN** front desk checks out a guest while a Telebirr charge on the folio is still waiting for the guest
- **THEN** check-out is refused until the charge ends

### Requirement: Extend a stay
Front desk SHALL be able to extend a stay when the room is free for the extra nights.

#### Scenario: Room booked after the stay
- **WHEN** a guest asks to stay one more night and the room is booked that night
- **THEN** the extension is refused and front desk is offered a room move

#### Scenario: Extend into a free night
- **WHEN** a guest due out on 14 December extends to 15 December and the room is free that night
- **THEN** the stay ends on 15 December, and the night of 14 December is charged once it begins

### Requirement: Move rooms
Front desk SHALL be able to move a checked-in guest to another ready room. The folio SHALL move with the guest and the old room SHALL become dirty.

#### Scenario: Guest moves
- **WHEN** front desk moves the guest from room 104 to ready room 201
- **THEN** room 201 is occupied, room 104 is dirty, and the folio is unchanged

#### Scenario: Move to another type, keeping the rate
- **WHEN** front desk moves a Twin guest to a ready Deluxe room and keeps the guest's rate
- **THEN** later nights post at the Twin rate

### Requirement: Cancel and no-show
Front desk SHALL be able to cancel a booking before check-in, and mark it no-show after its check-in date has passed without check-in.

#### Scenario: Guest never arrives
- **WHEN** front desk marks yesterday's unchecked-in booking no-show
- **THEN** the booking shows no-show and its nights become free

#### Scenario: No-show on the arrival date
- **WHEN** front desk marks a booking no-show on its own check-in date
- **THEN** it is refused, because the guest may still arrive today

#### Scenario: Guest cancels
- **WHEN** front desk cancels a booking for next week with the note "Changed plans"
- **THEN** the booking shows cancelled, its nights become free, and the note is recorded

### Requirement: Room board
Front desk SHALL see every room with its status, current guest, and today's arrivals and departures.

#### Scenario: Morning view
- **WHEN** front desk opens the room board
- **THEN** rooms due to check out today and bookings due to arrive today are marked

#### Scenario: Overdue departure
- **WHEN** a guest due out today is still checked in after the check-out time
- **THEN** the room board marks the room overdue

#### Scenario: Inn switched off
- **WHEN** admin switches the inn off
- **THEN** the room board, the bookings and the housekeeping board are hidden and their requests are refused
