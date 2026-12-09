# Spec Delta

## Purpose

Gives admin a live view of today's operations and reports on revenue, staff and exceptions over any period.

## ADDED Requirements

### Requirement: Admin only
Dashboard, reports and the audit log viewer SHALL be available only to admin.

#### Scenario: Cashier opens reports
- **WHEN** a cashier tries to open the reports screen
- **THEN** access is refused

### Requirement: Today dashboard
The dashboard SHALL show for today: revenue, open bills, occupied tables of total, open tabs, rounds awaiting cashier, tickets in the bar and in the kitchen, open customer calls, rooms occupied of total, arrivals, departures, and lounge reservations.

#### Scenario: New payment
- **WHEN** a 690 ETB payment is recorded
- **THEN** today's revenue on an open dashboard rises by 690 ETB

### Requirement: Revenue reports
Admin SHALL see revenue for a chosen date range broken down by payment method, by bill owner, by station (bar or kitchen), by section, and room-night revenue.

#### Scenario: Station split
- **WHEN** admin views last week's revenue by station
- **THEN** bar and kitchen revenue are shown separately and add up to food-and-drink revenue

### Requirement: Revenue rules
Revenue SHALL count paid amounts after discounts and comps, SHALL exclude tips and voided bills, and SHALL count a charged-to-room bill once, when it is charged.

#### Scenario: Room charge then folio payment
- **WHEN** a 900 ETB bill is charged to a room and the guest later pays the folio
- **THEN** the 900 ETB is counted once, as food-and-drink revenue on the day it was charged

### Requirement: Tips report
Admin SHALL see tips per bill owner for a date range.

#### Scenario: Waiter tips
- **WHEN** admin views this month's tips
- **THEN** each waiter and bartender is listed with their tip total in ETB

### Requirement: Exceptions report
Admin SHALL see every discount, comp, void, rejected round, manual payment, overpayment and cash-drawer difference in a date range, with staff member, amount and reason.

#### Scenario: Discounts this week
- **WHEN** admin views this week's exceptions filtered to discounts
- **THEN** each discount is listed with who gave it, the amount, the reason and who approved it if needed

#### Scenario: Manual payments to review
- **WHEN** admin filters exceptions to manual payments
- **THEN** each manual payment is listed with its method, reference, reason and staff member

### Requirement: Audit log viewer
Admin SHALL be able to browse and filter audit entries by date, staff member and action. The viewer MUST NOT offer editing or deleting.

#### Scenario: Filter by staff member
- **WHEN** admin filters the audit log to one cashier for yesterday
- **THEN** only that cashier's entries from yesterday are shown
