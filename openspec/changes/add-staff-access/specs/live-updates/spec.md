# Spec Delta

## Purpose

Keeps every staff screen current so that waiters, the cashier, the bar, the kitchen, the front desk and housekeeping act on the same state.

## ADDED Requirements

### Requirement: Live screen updates
When shared data changes, every open staff screen that shows that data SHALL update within 3 seconds without the user reloading the page.

#### Scenario: Cashier approves a round
- **WHEN** the cashier approves a round on one device
- **THEN** the bar or kitchen queue on another device shows the new ticket within 3 seconds

### Requirement: Reconnect after connection loss
When a staff screen loses its connection, the system SHALL show that it is offline and SHALL refresh the screen's data when the connection returns.

#### Scenario: Wi-Fi drops on a waiter's phone
- **WHEN** a waiter's phone loses connection for one minute and then reconnects
- **THEN** an offline notice shows during the outage and the tables screen shows current data after reconnecting

### Requirement: Conflicting actions
When two staff members act on the same record at once, the system SHALL apply the first action and SHALL reject the second with a message that the record has changed.

#### Scenario: Two cashiers approve the same round
- **WHEN** two cashiers press approve on the same round at the same time
- **THEN** one approval succeeds, one ticket set is created, and the other cashier sees "This round was already handled"
