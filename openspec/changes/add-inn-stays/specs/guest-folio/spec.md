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

### Requirement: Charge to room
When closing a bill, staff SHALL be able to choose "Charge to room", listing only rooms with a checked-in guest.

#### Scenario: Room not occupied
- **WHEN** a waiter chooses Charge to room
- **THEN** rooms with no checked-in guest are not offered

### Requirement: Confirm the guest
Before charging to a room, staff MUST enter the guest's surname; the charge SHALL be refused if it does not match the checked-in guest.

#### Scenario: Wrong surname
- **WHEN** a waiter charges to room 104 and enters a surname that does not match
- **THEN** the charge is refused and nothing is posted

### Requirement: Posting a room charge
A room charge SHALL post the bill or bill part total, including any tip, to the folio as one line linked to the bill, and SHALL count that bill or part as paid.

#### Scenario: Split bill with room charge
- **WHEN** one part of a split bill is charged to room 104 and the other is paid in cash
- **THEN** the folio gets one line for that part and the bill closes

### Requirement: Folio payments
Front desk SHALL be able to take payments to a folio by Cash, Card, Telebirr or CBE Birr at any time during the stay. Non-cash payments follow the payment-gateway capability.

#### Scenario: Deposit on arrival
- **WHEN** front desk records a 3,500 ETB cash payment at check-in
- **THEN** the folio shows the payment and the balance drops by 3,500 ETB

### Requirement: Folio corrections
Folio lines MUST NOT be edited or deleted. Front desk SHALL correct a mistake by adding a reversing line with a reason.

#### Scenario: Wrong charge
- **WHEN** a bar bill was posted to the wrong room
- **THEN** front desk adds a reversal with a reason and the original line stays visible
