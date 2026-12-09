# Spec Delta

## Purpose

Lets guests ask online for a room or a lounge table, and lets the front desk turn each request into a real booking or reservation, or decline it.

## ADDED Requirements

### Requirement: Room request form
The public site SHALL offer a room request form with guest name, phone, check-in date, check-out date, number of guests, preferred room type and an optional note.

#### Scenario: Check-out before check-in
- **WHEN** a guest submits a request with check-out on or before check-in
- **THEN** the request is not sent and the dates are flagged

### Requirement: Lounge request form
The public site SHALL offer a lounge request form with guest name, phone, date, start time, party size, preferred section and an optional note.

#### Scenario: Date in the past
- **WHEN** a guest submits a lounge request for yesterday
- **THEN** the request is not sent and the date is flagged

### Requirement: Request is not a booking
After sending a request the guest SHALL be told it is not yet confirmed and that Flamingo will call them. A request MUST NOT hold a room or table.

#### Scenario: Request sent
- **WHEN** a guest sends a room request
- **THEN** they see "Request received. We will call you to confirm." and room availability is unchanged

### Requirement: Request queue
Front desk and admin SHALL see open requests, oldest first, with all details and whether matching rooms or tables are currently free.

#### Scenario: No room free
- **WHEN** a room request asks for dates when no room of that type is free
- **THEN** the request shows "Not available" in the queue

### Requirement: Confirm a request
Front desk SHALL be able to confirm a request, which opens a pre-filled booking or reservation form. The request SHALL close as confirmed only when that booking or reservation is saved.

#### Scenario: Confirm a room request
- **WHEN** front desk confirms a room request and saves the pre-filled booking
- **THEN** the booking exists and the request shows confirmed with a link to it

### Requirement: Decline a request
Front desk SHALL be able to decline a request with a reason.

#### Scenario: Decline without reason
- **WHEN** front desk declines a request without a reason
- **THEN** the decline is refused until a reason is entered

### Requirement: Spam limits
The public site SHALL refuse more than 5 requests from the same phone number within 24 hours.

#### Scenario: Sixth request
- **WHEN** a sixth request arrives from the same phone number within 24 hours
- **THEN** it is refused with a message to call Flamingo instead
