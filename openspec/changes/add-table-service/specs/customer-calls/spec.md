# Spec Delta

## Purpose

Lets a seated guest ask for a waiter, and makes sure the request reaches someone who will come.

## ADDED Requirements

### Requirement: Guest calls a waiter
A guest SHALL be able to call a waiter for the table they are seated at. A table SHALL have at most one open call.

#### Scenario: Table already calling
- **WHEN** a guest calls from table 7 while table 7 already has an open call
- **THEN** no new call is made and the guest is told a waiter is already on the way

### Requirement: Call routing
A call SHALL go to the waiter assigned to the table, or to all waiters on shift if the table is unassigned.

#### Scenario: Unassigned table
- **WHEN** a guest calls from an unassigned table
- **THEN** every signed-in waiter sees the call

### Requirement: Attend a call
A waiter SHALL be able to attend a call, which closes it and opens that table's bill screen.

#### Scenario: Waiter attends
- **WHEN** a waiter chooses "Attend" on the call from table 7
- **THEN** the call disappears for all waiters and table 7 opens
