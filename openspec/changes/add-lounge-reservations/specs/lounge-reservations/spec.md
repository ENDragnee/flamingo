# Spec Delta

## Purpose

Lets Flamingo take bookings for lounge sections and VIP tables, see who is expected, and seat guests smoothly when they arrive.

## ADDED Requirements

### Requirement: Create a reservation
Front desk, admin and waiters SHALL be able to create a reservation with guest name, phone, party size, date, start time, length, and either a section or a specific table. A reservation takes no deposit and sets no minimum spend.

#### Scenario: Book a VIP table
- **WHEN** front desk books table V1 for "Saba", 6 guests, Friday 21:00 for 3 hours
- **THEN** the reservation is saved as booked, from Friday 21:00 to Saturday 00:00

#### Scenario: Book a section
- **WHEN** a waiter books "any table in the Lounge" for "Rahel", 4 guests, tonight at 19:00
- **THEN** the reservation is saved as booked with no table

#### Scenario: Missing details
- **WHEN** staff save a reservation without a guest name, or with both a table and a section
- **THEN** it is refused and the field is named

#### Scenario: Start in the past
- **WHEN** staff book a table for a start time more than 30 minutes ago
- **THEN** it is refused

#### Scenario: Not allowed
- **WHEN** a cashier or a kitchen account tries to create a reservation
- **THEN** it is refused

### Requirement: Default reservation length
A reservation made without a length SHALL last the venue's default length, 2 hours unless admin changes it, and its end time SHALL be stored with it.

#### Scenario: No length given
- **WHEN** staff book L2 at 20:00 without choosing a length
- **THEN** the reservation runs from 20:00 to 22:00

#### Scenario: Admin changes the default
- **WHEN** admin sets the default length to 3 hours
- **THEN** new bookings default to 3 hours, and existing bookings keep their end times

### Requirement: Capacity check
The system SHALL warn when the party size is larger than the booked table's seat count.

#### Scenario: Too many guests
- **WHEN** staff book a 4-seat table for 6 guests
- **THEN** a warning shows and staff must confirm to save

#### Scenario: Confirmed over capacity
- **WHEN** staff confirm the warning
- **THEN** the reservation is saved and marks that the party is larger than the table

### Requirement: Section-full warning
The system SHALL warn when a section booking's time meets as many live reservations in that section as the section has tables.

#### Scenario: Lounge looks full
- **WHEN** the Lounge's 6 tables each have a booking at 20:00 and staff book "any Lounge table" at 20:30
- **THEN** a warning shows and staff must confirm to save

### Requirement: Overlap check
The system MUST NOT allow two booked reservations on the same table with overlapping times.

#### Scenario: Overlapping booking
- **WHEN** V1 is booked Friday 21:00 to 00:00 and staff try to book V1 Friday 23:00
- **THEN** the second booking is refused and the clash is shown

#### Scenario: Back to back
- **WHEN** V1 is booked 19:00 to 21:00 and staff book V1 from 21:00
- **THEN** the second booking is saved

#### Scenario: Two staff at once
- **WHEN** two staff book V1 for overlapping times at the same moment
- **THEN** one booking is saved and the other is refused with the clash

#### Scenario: Ended reservations free the table
- **WHEN** a reservation on V1 at 21:00 is cancelled and staff book V1 at 21:00
- **THEN** the new booking is saved

### Requirement: Change a reservation
Staff who may book SHALL be able to change a booked reservation's guest, phone, party size, time, length, place and note, with the overlap and capacity checks run again.

#### Scenario: Move to a clashing time
- **WHEN** staff move Saba's V1 booking to a time V1 is already booked
- **THEN** the change is refused and the clash is shown

#### Scenario: Change after seating
- **WHEN** staff try to change a reservation that is seated
- **THEN** it is refused

#### Scenario: Changed by someone else
- **WHEN** two staff change the same reservation at once
- **THEN** one change is saved and the other is told the record changed

### Requirement: Section reservations
A reservation for a section without a table SHALL be given a table in that section at seating.

#### Scenario: Seat a section booking
- **WHEN** a Lounge-section reservation arrives
- **THEN** staff must pick a free Lounge table to seat them

#### Scenario: Table from another section
- **WHEN** staff try to seat a Lounge-section reservation at a Terrace table
- **THEN** it is refused

### Requirement: Seat a reservation
Seating a reservation SHALL open a bill on its table and set the reservation to seated. The bill SHALL belong to the table's waiter.

#### Scenario: Guest arrives
- **WHEN** a waiter seats Saba's reservation at V1
- **THEN** V1 has an open bill and the reservation shows seated

#### Scenario: Front desk seats a waiter's table
- **WHEN** front desk seats Saba at V1, which is assigned to Abel
- **THEN** the bill on V1 belongs to Abel and Abel is told "V1: Saba, party of 6, is seated"

#### Scenario: Booked table still occupied
- **WHEN** staff seat a V1 reservation while V1 still has an open bill
- **THEN** seating at V1 is refused and staff can pick another free table

#### Scenario: Day not open
- **WHEN** staff seat a reservation before the cashier has opened the day
- **THEN** it is refused with "The day has not been opened yet"

#### Scenario: Too early
- **WHEN** staff try to seat a 21:00 reservation at 17:00
- **THEN** it is refused

### Requirement: Reservation end states
A reservation SHALL become completed when its bill closes, cancelled when staff cancel it, and no-show when staff mark it so after its start time.

#### Scenario: Guest does not come
- **WHEN** staff mark a reservation no-show 30 minutes after its start time
- **THEN** the reservation shows no-show and its table is free for that time

#### Scenario: No-show before the start
- **WHEN** staff try to mark a 21:00 reservation no-show at 20:45
- **THEN** it is refused

#### Scenario: Bill paid
- **WHEN** the last part of a seated reservation's bill is paid
- **THEN** the reservation shows completed

#### Scenario: Guest cancels
- **WHEN** front desk cancels Saba's booked reservation
- **THEN** it shows cancelled and V1 is free for that time

#### Scenario: Left without ordering
- **WHEN** a seated party leaves before any round is sent and staff mark it "Left without ordering"
- **THEN** its empty bill is closed, the table is free, and the reservation shows completed

#### Scenario: Late guest
- **WHEN** a booked reservation is more than 30 minutes past its start time
- **THEN** it shows "Over 30 min late" on the list and the board

### Requirement: Reservations list
Front desk, admin and waiters SHALL see reservations for today, coming up and past, each with its guest, party, time, place and status. Only front desk and admin SHALL see the guest's phone.

#### Scenario: Tonight's list
- **WHEN** front desk opens Reservations
- **THEN** today's reservations show in time order with their status

#### Scenario: Waiter's list
- **WHEN** a waiter opens Reservations
- **THEN** the guests' phone numbers are not shown

### Requirement: Upcoming reservations on the table board
The waiter's table board SHALL show a table's next reservation within the next 3 hours.

#### Scenario: Table booked tonight
- **WHEN** table L2 is booked for 20:00 and it is 18:30
- **THEN** L2 shows "Reserved 20:00" on the board

#### Scenario: Seat from the board
- **WHEN** a waiter taps L2 with Saba's reservation at 20:00
- **THEN** the waiter can seat Saba from there

### Requirement: Lounge can be switched off
When admin switches the lounge module off, reservations SHALL be hidden and refused for everyone, and the table board SHALL show no reservations.

#### Scenario: Lounge off
- **WHEN** admin switches the lounge module off
- **THEN** the Reservations screen is gone, its requests are refused, and the board shows no "Reserved" badges
