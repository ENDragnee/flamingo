# Spec Delta

## Purpose

Lets guests ask online for a room or a lounge table, and lets the front desk turn each request into a real booking or reservation, or decline it.

## ADDED Requirements

### Requirement: Room request form
The public site SHALL offer a room request form with guest name, phone, check-in date, check-out date, number of guests, an optional preferred room type and an optional note. Each wrong field SHALL be flagged with its own message, and a request SHALL NOT be sent until every field is right.

#### Scenario: Check-out before check-in
- **WHEN** a guest submits a request with check-out on or before check-in
- **THEN** the request is not sent and the check-out date is flagged "Check-out must be after check-in"

#### Scenario: Too many guests for the room
- **WHEN** a guest asks for a Deluxe room, which takes 3 guests, for 4 guests
- **THEN** the request is not sent and the number of guests is flagged "A Deluxe room takes at most 3 guests"

#### Scenario: Phone number not valid
- **WHEN** a guest enters "12345" as their phone number
- **THEN** the request is not sent and the phone is flagged with an example of a valid number

#### Scenario: No preferred room type
- **WHEN** a guest leaves the room type on "No preference" and sends the request
- **THEN** the request is received with no room type

### Requirement: Lounge request form
The public site SHALL offer a lounge request form with guest name, phone, date, start time, party size, an optional preferred area and an optional note.

#### Scenario: Date in the past
- **WHEN** a guest submits a lounge request for yesterday
- **THEN** the request is not sent and the date is flagged

#### Scenario: Time already passed
- **WHEN** at 21:00 a guest asks for a table today at 20:00
- **THEN** the request is not sent and the time is flagged "Choose a time later than now"

#### Scenario: Party too large
- **WHEN** a guest asks for a table for 120 people
- **THEN** the request is not sent and the party size asks them to call instead

### Requirement: Request is not a booking
After sending a request the guest SHALL be told it is not yet confirmed and that Flamingo will call them. A request MUST NOT hold a room or table.

#### Scenario: Request sent
- **WHEN** a guest sends a room request
- **THEN** they see "Request received. We will call you to confirm." and room availability is unchanged

#### Scenario: Lounge request holds no table
- **WHEN** a guest asks for the Terrace tomorrow at 20:00 and a waiter then books the last Terrace table for that time
- **THEN** the waiter's booking is saved

### Requirement: Request queue
Front desk and admin SHALL see open requests, oldest first, with all details and whether matching rooms or tables are currently free. They SHALL also see decided requests, newest decision first, with who decided, when, and the booking, reservation or reason.

#### Scenario: Oldest first
- **WHEN** requests arrived at 09:00, 10:00 and 11:00
- **THEN** the open list shows the 09:00 request first

#### Scenario: No room free
- **WHEN** a room request asks for dates when no room of that type is free
- **THEN** the request shows "Not available" in the queue

#### Scenario: Table free
- **WHEN** a lounge request asks for 6 guests on the Terrace at 20:00 and a Terrace table for 6 is free then
- **THEN** the request shows "Free" in the queue

#### Scenario: Date passed
- **WHEN** a lounge request for yesterday evening is still open
- **THEN** the request shows "Date passed" in the queue

#### Scenario: Queue updates live
- **WHEN** a guest sends a request while front desk has the queue open
- **THEN** it appears in the queue within 5 seconds without a reload

#### Scenario: Long queue
- **WHEN** 120 requests are open
- **THEN** the queue shows them 50 at a time, with none shown twice and none missed

#### Scenario: Waiter opens the requests
- **WHEN** a waiter asks for the request queue
- **THEN** it is refused, even when the request is malformed

### Requirement: New request notice
Front desk SHALL be notified of each new request, and the notice SHALL go away once the request is decided.

#### Scenario: New request reaches front desk
- **WHEN** a guest sends a room request for 12 to 14 January for 2 guests
- **THEN** each front desk account gets a notice "Room request: {name}, 12–14 Jan, 2 guests" that opens the request

#### Scenario: Request decided elsewhere
- **WHEN** one front desk member confirms a request
- **THEN** the notice about it disappears for every other front desk member

### Requirement: Confirm a request
Front desk SHALL be able to confirm a request, which opens a pre-filled booking or reservation form. The request SHALL close as confirmed only when that booking or reservation is saved, in the same step. Front desk SHALL also be able to confirm a request by linking a booking or reservation already made by hand.

#### Scenario: Confirm a room request
- **WHEN** front desk confirms a room request and saves the pre-filled booking
- **THEN** the booking exists and the request shows confirmed with a link to it

#### Scenario: Confirm a lounge request
- **WHEN** front desk confirms a lounge request and saves the pre-filled reservation at table V1
- **THEN** the reservation exists and the request shows confirmed with a link to it

#### Scenario: Booking refused
- **WHEN** front desk confirms a room request but the last room of that type was booked meanwhile
- **THEN** the booking is refused with the full night, no booking is saved and the request stays open

#### Scenario: Link a booking made by hand
- **WHEN** front desk already booked the guest by phone and links that booking to the request
- **THEN** the request shows confirmed with a link to that booking and no second booking is made

#### Scenario: Booking already linked
- **WHEN** front desk links a booking that another request already points at
- **THEN** the link is refused and names the other request

#### Scenario: Two staff confirm at once
- **WHEN** two front desk members confirm the same request at the same moment
- **THEN** one confirmation is saved and the other is told the request was already handled

#### Scenario: Confirm without the inn
- **WHEN** the inn is switched off and front desk tries to confirm a room request
- **THEN** it is refused and the request stays open

### Requirement: Decline a request
Front desk SHALL be able to decline a request with a reason.

#### Scenario: Decline without reason
- **WHEN** front desk declines a request without a reason
- **THEN** the decline is refused until a reason is entered

#### Scenario: Decline a request
- **WHEN** front desk declines a request with "No Suite free on those dates"
- **THEN** the request moves to the declined list with the reason, who declined it and when

#### Scenario: Decided request
- **WHEN** front desk declines a request that was already confirmed
- **THEN** it is refused and the request stays confirmed

### Requirement: Spam limits
The public site SHALL refuse more than 5 requests from the same phone number within 24 hours, and SHALL limit how many requests one connection can send, without asking the guest to solve a puzzle.

#### Scenario: Sixth request
- **WHEN** a sixth request arrives from the same phone number within 24 hours
- **THEN** it is refused with a message to call Flamingo instead

#### Scenario: Phone written differently
- **WHEN** five requests came from "0911 234 567" and a sixth comes from "+251911234567"
- **THEN** it is refused as the sixth from the same phone

#### Scenario: Too many from one connection
- **WHEN** an eleventh request arrives from one connection within an hour
- **THEN** it is refused with a message to try later or call Flamingo

#### Scenario: Hidden field filled
- **WHEN** a request arrives with the hidden field that people never see filled in
- **THEN** the sender sees the usual "Request received" message and nothing reaches front desk

#### Scenario: Form sent too fast
- **WHEN** a request arrives less than 3 seconds after the form was loaded
- **THEN** the sender sees the usual "Request received" message and nothing reaches front desk

#### Scenario: Old form
- **WHEN** a guest sends a form that has been open for more than 2 hours
- **THEN** it is not sent and they are asked to reload the page

### Requirement: Requests switched off
While online requests are switched off, the public site SHALL NOT offer the request forms and SHALL ask guests to call. A room request SHALL also need the inn switched on, and a lounge request the lounge.

#### Scenario: Requests switched off
- **WHEN** admin switches online requests off and a guest opens the room request page
- **THEN** the page says online requests are closed with Flamingo's phone number, and a request sent anyway is refused

#### Scenario: Inn switched off on the site
- **WHEN** the inn is switched off
- **THEN** the site offers no room request, and still offers the lounge request
