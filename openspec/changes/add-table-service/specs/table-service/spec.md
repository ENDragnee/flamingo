# Spec Delta

## Purpose

Lets waiters and bartenders open bills for guests, add items in rounds, follow each round to the guest's table, and be told when something needs their attention.

## ADDED Requirements

### Requirement: Bills need an open business day
Bills and tabs SHALL be opened only while a business day is open. When no day is open, the system SHALL tell the waiter or bartender that the cashier must open the day first.

#### Scenario: First waiter in before the cashier
- **WHEN** a waiter tries to open a bill before the cashier has opened the business day
- **THEN** no bill is opened and the waiter sees "The day has not been opened yet. Ask the cashier."

### Requirement: Open a table bill
A waiter SHALL be able to open a bill on a table assigned to them or on an unassigned table. A table SHALL have at most one open bill.

#### Scenario: Table assigned to another waiter
- **WHEN** a waiter taps a table assigned to a different waiter
- **THEN** the table is shown as locked and no bill is opened

#### Scenario: Table already has a bill
- **WHEN** a waiter opens a table that has an open bill
- **THEN** the existing bill is shown instead of a new one

### Requirement: Open a tab
A waiter or bartender SHALL be able to open a tab under a guest name, without a table. The staff member who opens it is its owner.

#### Scenario: Bartender opens a tab at the counter
- **WHEN** a bartender opens a tab for "Yonas"
- **THEN** the tab appears in the open tabs list owned by that bartender

### Requirement: Move a tab to a table
The owner of a tab SHALL be able to move it to a free table they may use. The tab's rounds and items SHALL carry over.

#### Scenario: Guest moves from the bar to the lounge
- **WHEN** the owner moves tab "Yonas" to free lounge table L2
- **THEN** L2 shows the bill with all earlier rounds and the tab leaves the tabs list

### Requirement: Rounds
Items SHALL be added to a bill in rounds. A round starts as a draft that its bill's owner can change freely until it is sent to the cashier.

#### Scenario: Change quantities in a draft
- **WHEN** a waiter adds two Mojitos to a draft and then removes one
- **THEN** the draft shows one Mojito

#### Scenario: Empty draft
- **WHEN** the last item is removed from a draft
- **THEN** the draft round is removed

### Requirement: Send a round to the cashier
The bill's owner SHALL be able to send a draft round to the cashier. A sent round MUST NOT be changed until the cashier rejects it.

#### Scenario: Send a round
- **WHEN** a waiter sends a draft round
- **THEN** the round shows "Awaiting cashier" and its items can no longer be changed

### Requirement: Edit a rejected round
When the cashier rejects a round, the bill's owner SHALL see the reason and SHALL be able to edit the round and send it again.

#### Scenario: Item unavailable
- **WHEN** the cashier rejects a round with reason "Item unavailable"
- **THEN** the waiter sees the reason and can edit the round, which returns to draft

### Requirement: Mark served
The bill's owner SHALL be able to mark a ready ticket as served. A round is served when all its tickets are served.

#### Scenario: Round with drinks and food
- **WHEN** the bar ticket is served but the kitchen ticket is still being prepared
- **THEN** the round is not yet served

### Requirement: Waiter notifications
The system SHALL notify a bill's owner when one of their rounds is rejected, when one of their tickets is ready, and when a guest calls from one of their tables. Notifications stay until dismissed.

#### Scenario: Ticket ready
- **WHEN** the kitchen marks a ticket ready
- **THEN** the bill's owner sees "Table 5: K-104 is ready for pickup"

### Requirement: Table board
Waiters SHALL see every table grouped by section, showing whether it is free, who it is assigned to, its open bill total, and the most urgent status among its rounds.

#### Scenario: Ready and preparing at one table
- **WHEN** a table has one ticket ready and one being prepared
- **THEN** the board shows that table as "Ready to serve"

### Requirement: Open tab age
The open tabs list SHALL show each tab's owner, total and how long it has been open.

#### Scenario: Long-running tab
- **WHEN** a tab was opened 5 hours ago
- **THEN** the list shows it as open for 5 hours
