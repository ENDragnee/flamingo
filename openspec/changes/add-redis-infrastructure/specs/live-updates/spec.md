# Spec Delta

## Purpose

Live updates are not lost between a write's commit and its publish, and a person's own updates carry what changed.

## ADDED Requirements

### Requirement: Signals survive a failed publish
A committed write's signals SHALL be stored with it and sent at least once, even when the process stops before it publishes them. A rolled-back or refused write SHALL send nothing.

#### Scenario: The send fails
- **WHEN** a round is approved and the publish to the transport fails
- **THEN** the signals are sent by the `outbox` job within about a minute

### Requirement: A person's own topic carries the record
A `notification.changed` or `call.changed` signal on `user:{id}` SHALL carry the notification or call, and signals on shared topics SHALL carry only `{ type, id }`.

#### Scenario: A ticket is ready
- **WHEN** the bar marks a ticket ready
- **THEN** the bill owner's open inbox shows the notification without a refetch

#### Scenario: A late copy arrives
- **WHEN** a repeated copy of a dismissed notification arrives
- **THEN** it does not come back in the inbox
