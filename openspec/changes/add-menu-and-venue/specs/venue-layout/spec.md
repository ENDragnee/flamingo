# Spec Delta

## Purpose

Describes the physical floor: the sections of the venue, the tables in each, and which waiter is responsible for each table.

## ADDED Requirements

### Requirement: Sections
Admin SHALL be able to add, rename and remove sections. A section MUST NOT be removed while it has tables.

#### Scenario: Remove a section with tables
- **WHEN** admin tries to remove the Lounge section while it has tables
- **THEN** the section stays and admin is told to move or remove its tables first

### Requirement: Tables
Each table SHALL have a label unique across the venue, a section, and a seat count. Admin SHALL be able to add tables and move them between sections.

#### Scenario: Duplicate label
- **WHEN** admin adds a table labelled "V1" and "V1" already exists
- **THEN** the table is not created

### Requirement: Table removal
Admin SHALL be able to remove a table only when it has no open bill and no future reservation.

#### Scenario: Remove an occupied table
- **WHEN** admin tries to remove a table with an open bill
- **THEN** the table stays and the remove action is disabled

### Requirement: Waiter assignment
Admin SHALL be able to assign one active waiter to each table, or leave it unassigned. Deactivating a waiter, or changing their role away from waiter, SHALL unassign all their tables.

#### Scenario: Waiter deactivated
- **WHEN** admin deactivates a waiter assigned to tables 3 and 4
- **THEN** tables 3 and 4 become unassigned

#### Scenario: Waiter becomes a cashier
- **WHEN** admin changes a waiter assigned to table 5 to the cashier role
- **THEN** table 5 becomes unassigned

### Requirement: Share tables evenly
Admin SHALL be able to share all tables evenly across active waiters in one action.

#### Scenario: Two waiters, six tables
- **WHEN** admin chooses "Share evenly" with two active waiters and six tables
- **THEN** each waiter is assigned three tables
