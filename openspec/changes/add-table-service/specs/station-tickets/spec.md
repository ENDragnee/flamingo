# Spec Delta

## Purpose

Gives the bar and the kitchen each a queue of approved tickets to prepare, and tells waiters when their items are ready.

## ADDED Requirements

### Requirement: Station queues
The bar queue SHALL show only bar tickets and the kitchen queue only kitchen tickets, oldest first, each with ticket number, table or tab name, owner, items and time since approval.

#### Scenario: Bartender opens the bar queue
- **WHEN** a bartender opens the bar queue
- **THEN** no kitchen tickets are shown

### Requirement: Ticket numbers
Bar ticket numbers SHALL start with "B-" and kitchen ticket numbers with "K-". Each business day SHALL number its tickets from B-1 and K-1, counting up per station with no gaps (DEC-0034).

#### Scenario: First tickets
- **WHEN** the first round with food and drinks of a business day is approved
- **THEN** its tickets are numbered B-1 and K-1

#### Scenario: Next business day
- **WHEN** the bar's last ticket yesterday was B-212 and today's first bar ticket is approved
- **THEN** it is numbered B-1

### Requirement: Mark ready
Kitchen staff SHALL be able to mark kitchen tickets ready, and bartenders bar tickets. A ready ticket moves to the station's "Ready for pickup" list.

#### Scenario: Kitchen marks ready
- **WHEN** kitchen staff marks K-104 ready
- **THEN** K-104 moves to "Ready for pickup" and the bill's owner is notified

### Requirement: Bar counter serve
For a tab the bartender owns, the bartender SHALL be able to mark a bar ticket ready and served in one action.

#### Scenario: Drink handed over at the counter
- **WHEN** a bartender chooses "Serve" on a bar ticket for their own tab
- **THEN** the ticket becomes served without a separate ready step

### Requirement: Late ticket warning
A ticket waiting more than 15 minutes since approval SHALL be highlighted on its station queue.

#### Scenario: Slow ticket
- **WHEN** K-110 has waited 16 minutes
- **THEN** K-110 is highlighted in the kitchen queue
