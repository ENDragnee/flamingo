# Spec Delta

## Purpose

Keeps a running bill for each stay, including room nights and anything the guest charged to the room, and settles it before the guest leaves.

## ADDED Requirements

### Requirement: Folio lines
A folio SHALL list every night charge, every charged-to-room bill, and every payment, each with date, description and amount in ETB, and SHALL show the balance due.

#### Scenario: Two nights and a bar bill
- **WHEN** a folio has two nights at 3,500 ETB, a 900 ETB bar bill and a 4,000 ETB payment
- **THEN** the balance due is 3,900 ETB

### Requirement: Nightly charges
The system SHALL post the first night's rate at check-in and each later night's rate once per day while the guest stays.

#### Scenario: Second night
- **WHEN** a guest checked in yesterday is still checked in today
- **THEN** a second night charge is on the folio

#### Scenario: Leave before the check-out time
- **WHEN** a guest due out today checks out at 10:00, before the 11:00 check-out time
- **THEN** no night is charged for today

#### Scenario: The job runs twice
- **WHEN** the nightly charge job runs twice in one hour
- **THEN** each night is on the folio once

### Requirement: Charge to room
When closing a bill, staff SHALL be able to choose "Charge to room", listing only rooms with a checked-in guest.

#### Scenario: Room not occupied
- **WHEN** a waiter chooses Charge to room
- **THEN** rooms with no checked-in guest are not offered

#### Scenario: Inn switched off
- **WHEN** the inn is switched off and a waiter opens the payment sheet
- **THEN** Charge to room is not offered, and a charge to a room is refused

### Requirement: Confirm the guest
Before charging to a room, staff MUST enter the guest's surname; the charge SHALL be refused if it does not match the checked-in guest.

#### Scenario: Wrong surname
- **WHEN** a waiter charges to room 104 and enters a surname that does not match
- **THEN** the charge is refused and nothing is posted

#### Scenario: Surname in other letters' case
- **WHEN** the guest in room 104 is "Ahmed Ali" and the waiter types "ALI"
- **THEN** the charge is accepted

#### Scenario: Too many wrong surnames
- **WHEN** wrong surnames are typed five times for room 104 within 15 minutes
- **THEN** charges to room 104 are refused for 15 minutes, even with the right surname

### Requirement: Posting a room charge
A room charge SHALL post the bill or bill part total, including any tip, to the folio as one line linked to the bill, and SHALL count that bill or part as paid.

#### Scenario: Split bill with room charge
- **WHEN** one part of a split bill is charged to room 104 and the other is paid in cash
- **THEN** the folio gets one line for that part and the bill closes

#### Scenario: Tip on a room charge
- **WHEN** a 900 ETB bill is charged to room 104 with a 100 ETB tip
- **THEN** the folio gets one 1,000 ETB line, the bill is paid, and the tip is the bill owner's

### Requirement: Folio payments
Front desk SHALL be able to take payments to a folio by Cash, Card, Telebirr or CBE Birr at any time during the stay. Non-cash payments follow the payment-gateway capability.

#### Scenario: Deposit on arrival
- **WHEN** front desk records a 3,500 ETB cash payment at check-in
- **THEN** the folio shows the payment and the balance drops by 3,500 ETB

#### Scenario: More than is due
- **WHEN** the folio shows 3,500 ETB due and front desk records a 5,000 ETB payment
- **THEN** the payment is refused and the amount due is shown

#### Scenario: Telebirr on the folio
- **WHEN** front desk starts a 3,500 ETB Telebirr charge on the folio and the provider confirms it
- **THEN** the folio shows the payment and the balance drops by 3,500 ETB

#### Scenario: Day not open
- **WHEN** front desk records a folio payment while no business day is open
- **THEN** the payment is refused and front desk is told to ask the cashier to open the day

### Requirement: Folio corrections
Folio lines MUST NOT be edited or deleted. Front desk SHALL correct a mistake by adding a reversing line with a reason.

#### Scenario: Wrong charge
- **WHEN** a bar bill was posted to the wrong room
- **THEN** front desk adds a reversal with a reason and the original line stays visible

#### Scenario: Move a charge to the right room
- **WHEN** front desk reverses a bar bill posted to room 104 and names room 201 with its guest's surname
- **THEN** room 104's folio shows the charge and its reversal, and room 201's folio shows the charge

#### Scenario: Reverse a payment
- **WHEN** front desk tries to reverse a payment line
- **THEN** it is refused, because payments are never changed

#### Scenario: Reversal leaves the guest owed money
- **WHEN** a folio's nights are paid and front desk reverses one of them
- **THEN** the reversal is refused, because the folio would owe the guest money
