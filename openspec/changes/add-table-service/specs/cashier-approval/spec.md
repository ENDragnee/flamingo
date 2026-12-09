# Spec Delta

## Purpose

Gives the cashier control over what the bar and kitchen prepare: every round is checked and approved before any station sees it.

## ADDED Requirements

### Requirement: Approval queue
The cashier SHALL see every round sent for approval, oldest first, with its bill (table or tab), owner, items and subtotal in ETB.

#### Scenario: Two rounds waiting
- **WHEN** rounds from table 2 and tab "Yonas" are waiting
- **THEN** both appear in the queue with the older one first

### Requirement: Approve a round
The cashier SHALL be able to approve a round. Approval MUST create one ticket per station that has items in the round, each with its own number.

#### Scenario: Mixed round
- **WHEN** the cashier approves a round with two beers and one Tibs
- **THEN** a bar ticket with the beers and a kitchen ticket with the Tibs are created

#### Scenario: Drinks only
- **WHEN** the cashier approves a round with only drinks
- **THEN** only a bar ticket is created

### Requirement: Reject a round
The cashier SHALL be able to reject a round with a reason: item unavailable, wrong table, needs clarification, or other with a note.

#### Scenario: Reject with other
- **WHEN** the cashier rejects a round choosing "Other" without a note
- **THEN** the rejection is refused until a note is entered

### Requirement: Rounds never skip the cashier
No round SHALL reach a station without cashier approval, whoever created it.

#### Scenario: Bartender's own tab
- **WHEN** a bartender sends a round on a tab they own
- **THEN** the round waits in the cashier queue like any other
