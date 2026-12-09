# Spec Delta

## Purpose

Ends each business day cleanly: no bill or tab left open, and the cash in the drawer checked against the cash the system recorded.

## ADDED Requirements

### Requirement: Business day
All payments SHALL belong to the open business day. A new business day SHALL open when the previous one is closed, regardless of the calendar date.

#### Scenario: Payment after midnight
- **WHEN** a bar bill is paid at 01:30 before the day is closed
- **THEN** the payment belongs to the business day that started the previous morning

### Requirement: Open bills block day close
The cashier or admin SHALL be able to close the business day only when no table bill or tab is open. The system SHALL list what is still open.

#### Scenario: Tab still open
- **WHEN** the cashier starts day close while tab "Yonas" is open
- **THEN** day close is refused and tab "Yonas" is listed with its owner and total

### Requirement: Cash count
At day close the cashier SHALL enter the counted cash in ETB. The system SHALL show expected cash (opening float plus cash payments of the day, including folio cash payments) and the difference.

#### Scenario: Drawer short
- **WHEN** expected cash is 12,400 ETB and the cashier counts 12,250 ETB
- **THEN** the system shows the drawer 150 ETB short

### Requirement: Explain a difference
When the counted cash differs from expected cash, the cashier MUST enter a note before the day closes.

#### Scenario: Close with a difference and no note
- **WHEN** the drawer is 150 ETB short and the cashier confirms without a note
- **THEN** the day does not close until a note is entered

### Requirement: Opening float
When a business day opens, the cashier SHALL enter the opening float in ETB.

#### Scenario: Start of day
- **WHEN** the cashier opens a new business day with 2,000 ETB float
- **THEN** expected cash for that day starts at 2,000 ETB

### Requirement: Day close record
Each closed day SHALL keep its totals by payment method, expected cash, counted cash, difference, note, and who closed it. A closed day MUST NOT be reopened.

#### Scenario: View a closed day
- **WHEN** admin opens last Friday's day close
- **THEN** its totals, cash count, difference and note are shown read-only
